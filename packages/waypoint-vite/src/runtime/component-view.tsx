import type { ErrorProps, PendingProps } from '@reduxjs/waypoint'
import type { InputSchemas } from '@reduxjs/waypoint/internal/selection'
import type { ComponentType } from 'react'

import type { BrowserSelector, FlightInputs, FlightRecord } from './model'
import type { ViewFields } from './selected-route'

import { serializeComponentInputs } from '@reduxjs/waypoint/internal/selection'
import { createContext, Suspense, useContext, useId } from 'react'

import { BoundaryView, ModuleView, useCallerInputs, useDocument, useHydrating, useRouteInputs } from './presentation'

export type ComponentViews = {
  default: ComponentType<ViewFields>
  select?: BrowserSelector
  Pending?: ComponentType<PendingProps<InputSchemas>>
  Error?: ComponentType<ErrorProps<InputSchemas>>
}

type Scope = { inputs: FlightInputs; document: boolean }

const ComponentScope = createContext<Scope | undefined>(undefined)
export const ComponentProvider = ComponentScope.Provider

const emptyRecord: FlightRecord = { entries: [], nullPrototype: false }

export function DefaultComponentError({ error }: Pick<ErrorProps, 'error'>) {
  return <p role="alert">{error.message}</p>
}

/**
 * The generated facade owns the boundary. Each occurrence renders its own component,
 * even when two occurrences get their data from the same navigation frame.
 */
export function bindComponent(file: string, view: ComponentViews, hasLoader: boolean) {
  const ErrorView = view.Error ?? DefaultComponentError

  /**
   * Reuse the result SSR produced for this position. A component with only a selector can also render for the
   * first time in the browser.
   */
  function Content({ caller, frameKey, scope }: { caller: string; frameKey: string; scope: Scope }) {
    const context = useDocument()
    const hydrating = useHydrating()

    const inputs = useRouteInputs(scope.inputs)
    const callerProps = useCallerInputs(caller)

    context.reachComponent?.(frameKey, file, caller)

    const waitForFrame = hydrating || (!scope.document && hasLoader)
    const serverContent = context.readComponent?.(frameKey, waitForFrame)
    if (serverContent !== undefined) return serverContent

    // Only the server can start a loader. This delivery didn't render these inputs.
    if (hasLoader) {
      const error = { message: 'No server result is available for these component inputs.' }
      return <ErrorView {...callerProps} {...inputs} error={error} />
    }

    return (
      <ModuleView
        key={caller}
        file={file}
        caller={caller}
        component={view.default}
        select={view.select}
        Error={ErrorView}
        data={emptyRecord}
        loaderData={emptyRecord}
        inputs={scope.inputs}
        snapshot={undefined}
        through={0}
      />
    )
  }

  /** This is the component the app imports. Its Pending view, if any, wraps this occurrence. */
  return function BoundComponent(props: Record<string, unknown>) {
    const id = useId()
    const scope = useContext(ComponentScope)
    if (!scope) throw new Error('Managed components require a Waypoint document.')

    // Only hydration replays the same render tree. A navigation can retain a different
    // layout tree in the browser, so look up the server result by its loader inputs.
    const caller = serializeComponentInputs(props)
    const frameKey = JSON.stringify(scope.document ? [id, file, caller] : [file, caller])
    const content = <Content key={caller} frameKey={frameKey} caller={caller} scope={scope} />

    if (!view.Pending) return content

    const fallback = (
      <BoundaryView
        component={view.Pending}
        caller={caller}
        inputs={scope.inputs}
        snapshot={undefined}
        through={0}
        failed={false}
      />
    )

    return <Suspense fallback={fallback}>{content}</Suspense>
  }
}
