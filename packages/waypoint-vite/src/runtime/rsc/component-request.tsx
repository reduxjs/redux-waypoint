import type { ComponentDataModule, ComponentDocument, ReportFailure } from '@reduxjs/waypoint/internal/server'
import type { ReactNode } from 'react'

import type { ComponentViews } from '../shared/component-view'
import type { StateUpdates } from '../shared/state-updates'

import { serializeComponentInputs } from '@reduxjs/waypoint/internal/selection'
import { componentLoaders, originalFields } from '@reduxjs/waypoint/internal/server'
import { cache, Suspense } from 'react'

import { ComponentProvider, DefaultComponentError } from '../shared/component-view'
import { createFlightRecordEncoder, encodeRouteInputs } from '../shared/flight-model'
import { BoundaryView, ComponentChildrenProvider, ModuleView } from '../shared/presentation'

/** The server data exports and client views for one component file. */
type ComponentModule = { data: ComponentDataModule; view: ComponentViews }

export type ComponentModules = ReadonlyMap<string, ComponentModule>
export type ComponentRequest = ReturnType<typeof componentRequest>

type RenderFromServer = (file: string, caller: string, children: ReactNode) => ReactNode

/** React reuses this binding when a Flight render retries after suspending. Each request gets its own binding. */
const requestBinding = cache((): { render?: RenderFromServer } => ({}))

/**
 * Give the component's RSC import a default export that uses the current request's renderer. Its children are content
 * for the view, so only the other props identify the component's loader work.
 */
export function serverComponent(file: string) {
  return function Reached({ children, ...inputs }: { children?: ReactNode } & Record<string, unknown>) {
    const render = requestBinding().render
    if (!render) throw new Error('Missing Waypoint component request.')

    return render(file, serializeComponentInputs(inputs), children)
  }
}

type ComponentRequestOptions = {
  document: ComponentDocument
  request: Request
  modules: ComponentModules
  updates: StateUpdates
  isDocument: boolean
  report: ReportFailure
}

/**
 * Bind managed components to this request's Redux store and route inputs. The root provides the renderer, and
 * each component starts loading when rendering reaches its JSX.
 */
export function componentRequest({ document, request, modules, updates, isDocument, report }: ComponentRequestOptions) {
  const { store, rawInputs, selectionSignal, context } = document
  const loadComponent = componentLoaders({ request, store, context }, rawInputs, selectionSignal, document.reader)
  const encodeRecord = createFlightRecordEncoder()
  const inputs = encodeRouteInputs(rawInputs, encodeRecord)

  const scope = { inputs, document: isDocument }

  /**
   * Render a component for a frame, or for a Server Component that passes these children. A browser caller provides
   * its own children around a frame. A frame that a refresh renders beside the tree has no caller, so its view gets
   * none.
   */
  function render(
    file: string,
    caller: string,
    from: 'frame' | 'server component' = 'frame',
    children?: ReactNode,
  ): ReactNode {
    const module = modules.get(file)
    if (!module) throw new Error(`Unknown managed component "${file}".`)

    const { data, view } = module
    const ErrorView = view.ErrorBoundary ?? DefaultComponentError
    let selection: ReturnType<typeof loadComponent> | undefined

    /**
     * Retry a pending selection with the same loader work. Once it settles, render the component or its ErrorBoundary.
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
        report(outcome.error, { phase: 'component', file })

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
          ErrorBoundary={ErrorView}
          data={encodeRecord(outcome.fields.data)}
          loaderData={encodeRecord(outcome.record.raw, () => originalFields(outcome.record))}
          inputs={inputs}
          snapshot={snapshot}
          through={through}
        />
      )
    }

    // A JSX facade already wraps the frame in its Pending boundary and provides its children.
    if (from === 'frame') return <Content />

    // A Server Component renders directly through RSC and needs the boundary here.
    let content = <Content />

    if (view.Pending) {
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

      content = <Suspense fallback={fallback}>{content}</Suspense>
    }

    // Flight renders the children as soon as it sends them. Outside the loader's wait, they start alongside it.
    return <ComponentChildrenProvider value={children}>{content}</ComponentChildrenProvider>
  }

  /** Make this renderer available to components anywhere below the route root for this request. */
  function Root({ children }: { children: ReactNode }) {
    requestBinding().render = (file, caller, children) => render(file, caller, 'server component', children)

    return <ComponentProvider value={scope}>{children}</ComponentProvider>
  }

  return { render, root: (content: ReactNode) => <Root>{content}</Root> }
}
