import type { ErrorProps, PendingProps } from '@reduxjs/waypoint'
import type { InputSchemas } from '@reduxjs/waypoint/internal/selection'
import type { ComponentType } from 'react'

import type { BrowserSelector, FlightInputs, FlightRecord } from './model'
import type { ViewFields } from './selected-route'

import { serializeComponentInputs } from '@reduxjs/waypoint/internal/selection'
import { createContext, Suspense, useContext, useId, useSyncExternalStore } from 'react'

import { BoundaryView, ModuleView, useCallerInputs, useDocument, useRouteInputs } from './presentation'

const noSubscription = () => () => {}

export type ComponentViews = {
  default: ComponentType<ViewFields>
  select?: BrowserSelector
  Pending?: ComponentType<PendingProps<InputSchemas>>
  Error?: ComponentType<ErrorProps<InputSchemas>>
}

type Scope = { inputs: FlightInputs; document: boolean; href: string }

const ComponentScope = createContext<Scope | undefined>(undefined)
export const ComponentProvider = ComponentScope.Provider

const emptyRecord: FlightRecord = { entries: [], nullPrototype: false }

export function DefaultComponentError({ error }: Pick<ErrorProps, 'error'>) {
  return <p role="alert">{error.message}</p>
}

/** The generated facade owns the boundary. The original function keeps its own
 * React fiber and can use ordinary hooks. Flight navigation has no SSR reach callback.
 */
export function bindComponent(file: string, view: ComponentViews, hasLoader: boolean) {
  const ErrorView = view.Error ?? DefaultComponentError

  function Content({ caller, position, scope }: { caller: string; position: string; scope: Scope }) {
    const context = useDocument()
    const hydrating = useSyncExternalStore(
      noSubscription,
      () => false,
      () => true,
    )

    const inputs = useRouteInputs(scope.inputs)
    const props = useCallerInputs(caller)

    if (scope.document) {
      context.slots?.reachComponent(position, file, caller)

      const content = context.readComponent?.(position, hydrating)
      if (content !== undefined) return content
    }

    if (hasLoader) {
      const error = { message: 'No server result is available for these component inputs.' }

      return (
        <>
          <ErrorView {...props} {...inputs} error={error} />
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

  return function BoundComponent(props: Record<string, unknown>) {
    const id = useId()
    const scope = useContext(ComponentScope)
    if (!scope) throw new Error('Managed components require a Waypoint document.')

    const caller = serializeComponentInputs(props)
    const position = JSON.stringify([id, file, caller])
    const content = <Content key={position} position={position} caller={caller} scope={scope} />

    return view.Pending ? (
      <Suspense
        fallback={
          <BoundaryView
            component={view.Pending}
            caller={caller}
            inputs={scope.inputs}
            snapshot={undefined}
            failed={false}
          />
        }
      >
        {content}
      </Suspense>
    ) : (
      content
    )
  }
}
