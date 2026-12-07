import type { ComponentDataModule, ComponentDocument } from '@reduxjs/waypoint/internal/server'
import type { ReactNode } from 'react'

import type { ComponentViews } from './component-view'
import type { RenderComponent } from './model'
import type { StateUpdates } from './state-updates'

import { serializeComponentInputs } from '@reduxjs/waypoint/internal/selection'
import { componentLoaders, originalFields } from '@reduxjs/waypoint/internal/server'
import { cache, Suspense } from 'react'

import { ComponentProvider, DefaultComponentError } from './component-view'
import { createFlightRecordEncoder, encodeRouteInputs } from './model'
import { BoundaryView, ModuleView } from './presentation'

/** The server data exports and client views for one component file. */
type ComponentModule = { data: ComponentDataModule; view: ComponentViews }

export type ComponentModules = ReadonlyMap<string, ComponentModule>
export type ComponentRequest = ReturnType<typeof componentRequest>

/** React reuses this binding when a Flight render retries after suspending. Each request gets its own binding. */
const requestBinding = cache((): { render?: RenderComponent } => ({}))

/** Give the component's RSC import a default export that uses the current request's renderer. */
export function serverComponent(file: string) {
  return function Reached(props: Record<string, unknown>) {
    const render = requestBinding().render
    if (!render) throw new Error('Missing Waypoint component request.')

    return render(file, serializeComponentInputs(props))
  }
}

/**
 * Bind managed components to this request's Redux store and route inputs. The root provides the renderer, and
 * each component starts loading when rendering reaches its JSX.
 */
export function componentRequest(
  document: ComponentDocument,
  request: Request,
  modules: ComponentModules,
  updates: StateUpdates,
  isDocument: boolean,
) {
  const { store, rawInputs, selectionSignal, context } = document
  const loadComponent = componentLoaders({ request, store, context }, rawInputs, selectionSignal, document.reader)
  const encodeRecord = createFlightRecordEncoder()
  const inputs = encodeRouteInputs(rawInputs, encodeRecord)

  const scope = { inputs, document: isDocument }

  function render(file: string, caller: string, from: 'frame' | 'server component' = 'frame'): ReactNode {
    const module = modules.get(file)
    if (!module) throw new Error(`Unknown managed component "${file}".`)

    const { data, view } = module
    const ErrorView = view.Error ?? DefaultComponentError
    let selection: ReturnType<typeof loadComponent> | undefined

    /**
     * Retry a pending selection with the same loader work. Once it settles, render the component or its Error
     * view.
     */
    function Content(): ReactNode {
      if (selectionSignal.aborted) return null

      selection ??= loadComponent(file, data, caller)
      const outcome = selection.current()
      if (outcome.status === 'pending') return outcome.work.then(Content, Content)

      // Hydrate with the Redux state the selector actually read. The store may already have changed.
      const state = outcome.status === 'ready' && data.select ? outcome.state : store.getState()
      const snapshot = isDocument ? state : undefined
      const through = updates.mark()

      if (outcome.status === 'failed') {
        console.error(`Component "${file}" failed.`, outcome.error)

        return (
          <BoundaryView
            component={ErrorView}
            inputs={inputs}
            caller={caller}
            snapshot={snapshot}
            through={through}
            retryable={outcome.producer !== undefined}
            failed
          />
        )
      }

      return (
        <ModuleView
          key={caller}
          file={file}
          caller={caller}
          component={view.default}
          select={view.select}
          Error={ErrorView}
          data={encodeRecord(outcome.fields.data)}
          loaderData={encodeRecord(outcome.record.raw, () => originalFields(outcome.record))}
          inputs={inputs}
          snapshot={snapshot}
          through={through}
        />
      )
    }

    // A JSX facade already wraps the frame in its Pending boundary. A Server
    // Component renders directly through RSC and needs the boundary here.
    if (from === 'frame' || !view.Pending) return <Content />

    const through = updates.mark()
    const fallback = (
      <BoundaryView
        component={view.Pending}
        inputs={inputs}
        caller={caller}
        snapshot={isDocument ? store.getState() : undefined}
        through={through}
        failed={false}
      />
    )

    return (
      <Suspense fallback={fallback}>
        <Content />
      </Suspense>
    )
  }

  /** Make this renderer available to components anywhere below the route root for this request. */
  function Root({ children }: { children: ReactNode }) {
    requestBinding().render = (file, caller) => render(file, caller, 'server component')

    return <ComponentProvider value={scope}>{children}</ComponentProvider>
  }

  return { render, root: (content: ReactNode) => <Root>{content}</Root> }
}
