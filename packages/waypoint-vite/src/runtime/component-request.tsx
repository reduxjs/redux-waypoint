import type { ComponentDataModule, MatchedDocument } from '@reduxjs/waypoint/internal/server'
import type { ReactNode } from 'react'

import type { ComponentViews } from './component-view'
import type { RenderComponent } from './model'

import { serializeComponentInputs } from '@reduxjs/waypoint/internal/selection'
import { componentLoaders, originalFields } from '@reduxjs/waypoint/internal/server'
import { cache, Suspense } from 'react'

import { ComponentProvider, DefaultComponentError } from './component-view'
import { createFlightRecordEncoder, encodeRouteInputs } from './model'
import { BoundaryView, ModuleView } from './presentation'

/** A managed component's server data module and its client views. */
type ComponentModule = { data: ComponentDataModule; view: ComponentViews }

export type ComponentModules = ReadonlyMap<string, ComponentModule>
export type ComponentRequest = ReturnType<typeof componentRequest>

/** React owns this cache for exactly one Flight render, including its suspended retries. */
const requestBinding = cache((): { render?: RenderComponent } => ({}))

/** A managed component's server facade. It renders through the request Root bound to the current Flight render. */
export function serverComponent(file: string) {
  /** Render this component for its serialized props through the current request's renderer. */
  return function Reached(props: Record<string, unknown>) {
    const render = requestBinding().render
    if (!render) throw new Error('Missing Waypoint component request.')

    return render(file, serializeComponentInputs(props))
  }
}

/**
 * Render managed components for one request. `root` binds the request to the route tree, and `render`
 * presents one reached component with its own loader, selection, and Pending and Error views.
 */
export function componentRequest(
  document: MatchedDocument,
  request: Request,
  modules: ComponentModules,
  isDocument: boolean,
) {
  const { store, rawInputs, selectionSignal } = document
  const loadComponent = componentLoaders(request, store, rawInputs, selectionSignal)
  const encodeRecord = createFlightRecordEncoder()
  const inputs = encodeRouteInputs(rawInputs, encodeRecord)

  const url = new URL(request.url)
  const scope = { inputs, document: isDocument, href: url.pathname + url.search }

  /** Present the managed component in `file` for one caller, inside its Pending boundary when it has one. */
  function render(file: string, caller: string): ReactNode {
    const module = modules.get(file)
    if (!module) throw new Error(`Unknown managed component "${file}".`)

    const { data, view } = module
    const ErrorView = view.Error ?? DefaultComponentError
    let selection: ReturnType<typeof loadComponent> | undefined

    /** Render the component's view once its selection is ready, or its Error view if the selection failed. */
    function Content(): ReactNode {
      if (selectionSignal.aborted) return null

      selection ??= loadComponent(file, data, caller)
      const outcome = selection.current()
      if (outcome.status === 'pending') return outcome.work.then(Content, Content)

      // A component with a selector hydrates from the state its selection was computed against.
      const state = outcome.status === 'ready' && data.select ? outcome.state : store.getState()
      const snapshot = isDocument ? state : undefined

      if (outcome.status === 'failed') {
        console.error(`Component "${file}" failed.`, outcome.error)

        return <BoundaryView component={ErrorView} inputs={inputs} caller={caller} snapshot={snapshot} failed />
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
        />
      )
    }

    if (!view.Pending) return <Content />

    const fallback = (
      <BoundaryView
        component={view.Pending}
        inputs={inputs}
        caller={caller}
        snapshot={isDocument ? store.getState() : undefined}
        failed={false}
      />
    )

    return (
      <Suspense fallback={fallback}>
        <Content />
      </Suspense>
    )
  }

  /** Bind this request's renderer for every component facade reached during this Flight render. */
  function Root({ children }: { children: ReactNode }) {
    requestBinding().render = render

    return <ComponentProvider value={scope}>{children}</ComponentProvider>
  }

  return { render, root: (content: ReactNode) => <Root>{content}</Root> }
}
