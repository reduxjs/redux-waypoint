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

/**
 * What every managed component in a request shares: the page's route inputs, whether it renders
 * the initial document, and the page to open when the browser has no server result.
 */
type Scope = { inputs: FlightInputs; document: boolean; href: string }

const ComponentScope = createContext<Scope | undefined>(undefined)
export const ComponentProvider = ComponentScope.Provider

const emptyRecord: FlightRecord = { entries: [], nullPrototype: false }

/** Shows the error message for a managed component that exports no Error view. */
export function DefaultComponentError({ error }: Pick<ErrorProps, 'error'>) {
  return <p role="alert">{error.message}</p>
}

/**
 * The generated facade owns the boundary. The original function keeps its own
 * React fiber and can use ordinary hooks. Flight navigation has no SSR reach callback.
 */
export function bindComponent(file: string, view: ComponentViews, hasLoader: boolean) {
  const ErrorView = view.Error ?? DefaultComponentError

  /** Renders this instance's server frame if it has one, else an Error view if it needs loader data, else its view. */
  function Content({ caller, position, scope }: { caller: string; position: string; scope: Scope }) {
    const context = useDocument()
    const hydrating = useHydrating()

    const inputs = useRouteInputs(scope.inputs)
    const callerProps = useCallerInputs(caller)

    if (scope.document) {
      context.slots?.reachComponent(position, file, caller)

      const serverContent = context.readComponent?.(position, hydrating)
      if (serverContent !== undefined) return serverContent
    }

    // Loader data exists only on the server, so the browser cannot render this component by itself.
    if (hasLoader) {
      const error = { message: 'No server result is available for these component inputs.' }

      return (
        <>
          <ErrorView {...callerProps} {...inputs} error={error} />
          {!scope.document && <a href={scope.href}>Open full page</a>}
        </>
      )
    }

    return (
      <ModuleView
        file={file}
        caller={caller}
        component={view.default}
        select={view.select}
        Error={ErrorView}
        data={emptyRecord}
        loaderData={emptyRecord}
        inputs={scope.inputs}
        snapshot={undefined}
      />
    )
  }

  /** The managed component callers render, wrapped in its Pending boundary if it has one. */
  return function BoundComponent(props: Record<string, unknown>) {
    const id = useId()
    const scope = useContext(ComponentScope)
    if (!scope) throw new Error('Managed components require a Waypoint document.')

    // useId matches between SSR and hydration, so the position finds this instance's server frame.
    const caller = serializeComponentInputs(props)
    const position = JSON.stringify([id, file, caller])
    const content = <Content key={position} position={position} caller={caller} scope={scope} />

    if (!view.Pending) return content

    const fallback = (
      <BoundaryView
        component={view.Pending}
        caller={caller}
        inputs={scope.inputs}
        snapshot={undefined}
        failed={false}
      />
    )

    return <Suspense fallback={fallback}>{content}</Suspense>
  }
}
