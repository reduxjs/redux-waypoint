import type { ComponentDataModule, MatchedDocument } from '@reduxjs/waypoint/internal/server'
import type { ReactNode } from 'react'

import type { ComponentViews } from './component-view'
import type { RenderComponent } from './model'

import { serializeComponentInputs } from '@reduxjs/waypoint/internal/selection'
import { componentLoaders, originalFields } from '@reduxjs/waypoint/internal/server'
import { cache, Suspense } from 'react'

import { ComponentProvider } from './component-view'
import { createFlightRecordEncoder, encodeRouteInputs } from './model'
import { BoundaryView, ModuleView } from './presentation'

export type ComponentModules = ReadonlyMap<string, { data: ComponentDataModule; view: ComponentViews }>

// React owns this cache for exactly one Flight render, including its suspended retries.
const requestBinding = cache((): { render?: RenderComponent } => ({}))
export function serverComponent(file: string) {
  return function Reached(props: Record<string, unknown>) {
    const render = requestBinding().render
    if (!render) throw new Error('Missing Waypoint component request.')
    return render(file, serializeComponentInputs(props))
  }
}

export function componentRequest(
  document: MatchedDocument,
  request: Request,
  modules: ComponentModules,
  initial: boolean,
) {
  const { store, rawInputs, selectionSignal } = document
  const load = componentLoaders(request, store, rawInputs, selectionSignal)
  const encode = createFlightRecordEncoder()
  const inputs = encodeRouteInputs(rawInputs, encode)
  const url = new URL(request.url)
  const scope = { inputs, document: initial, href: url.pathname + url.search }

  function render(file: string, caller: string): ReactNode {
    const module = modules.get(file)
    if (!module) throw new Error(`Unknown managed component "${file}".`)
    const { data, view } = module
    let selection: ReturnType<typeof load> | undefined

    function Content(): ReactNode {
      if (selectionSignal.aborted) return null
      selection ??= load(file, data, caller)
      const outcome = selection.current()
      if (outcome.status === 'pending') return outcome.work.then(Content, Content)
      const state = outcome.status === 'ready' && data.select ? outcome.state : store.getState()
      const snapshot = initial ? state : undefined

      if (outcome.status === 'failed') {
        console.error(`Component "${file}" failed.`, outcome.error)
        return view.Error ? (
          <BoundaryView component={view.Error} inputs={inputs} caller={caller} snapshot={snapshot} failed />
        ) : (
          <p role="alert">Unable to load this component.</p>
        )
      }

      return (
        <ModuleView
          file={file}
          caller={caller}
          component={view.default}
          select={view.select}
          Error={view.Error}
          key={caller}
          data={encode(outcome.fields.data)}
          loaderData={encode(outcome.record.raw, () => originalFields(outcome.record))}
          inputs={inputs}
          snapshot={snapshot}
        />
      )
    }

    return view.Pending ? (
      <Suspense
        fallback={
          <BoundaryView
            component={view.Pending}
            inputs={inputs}
            caller={caller}
            snapshot={initial ? store.getState() : undefined}
            failed={false}
          />
        }
      >
        <Content />
      </Suspense>
    ) : (
      <Content />
    )
  }

  function Root({ children }: { children: ReactNode }) {
    requestBinding().render = render
    return <ComponentProvider value={scope}>{children}</ComponentProvider>
  }

  return { render, root: (content: ReactNode) => <Root>{content}</Root> }
}
