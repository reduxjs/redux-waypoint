import type { ReactNode } from 'react'
import type { z } from 'zod'

import type { RouteData } from '../../src'
import type { SelectionReader } from '../../src/internal/route-selection'
import type { ModuleSelector } from '../../src/modules/selection-observer'
import type { RenderedData, RouteEntry, RouteView } from '../../src/navigation/route-data'

import { setImmediate } from 'node:timers/promises'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'

import { useRouteData } from '../../src'
import {
  createSelectionReader,
  createRouteEntry,
  createRouteSelection,
  fixedRouteView,
  selectedRouteView,
} from '../../src/internal/route-selection'
import { RouteDataProvider, useEnclosingRoutes } from '../../src/navigation/route-data'
import { defineStore } from '../../src/store'
import { deferred } from '../helpers/async'

const createStore = defineStore({
  reducer: {
    title: (state = 'Waypoint', action: { type: string; title?: string }) =>
      action.type === 'rename' && action.title ? action.title : state,
    revision: (state = 0, action: { type: string }) => (action.type === 'revise' ? state + 1 : state),
  },
})

type State = ReturnType<ReturnType<typeof createStore>['getState']>

/** The root layout's module, as the routes below it name it. */
type Root = { loader: () => { user: string } }

/** A layout that a route tree can reuse below itself. */
type Frame = { loader: () => { depth: string } }

/** The project route's module, as the routes below it name it. */
type Project = {
  params: z.ZodObject<{ id: z.ZodString }>
  search: z.ZodObject<{ compare: z.ZodOptional<z.ZodString> }>
  loader: () => { name: string; update: Promise<string> }
  select: (state: State) => { title: string }
}

const noInputs = { params: {}, search: {} }

/** The root layout and the project route above `/projects/42/members?compare=7`. */
function projectRoutes(reader: SelectionReader, loaderData: Record<string, unknown> = { name: 'Waypoint' }) {
  const root = createRouteEntry({ kind: 'layout', pattern: '/' }, 'root.tsx', noInputs, { user: 'Ada' }, reader)
  const project = createRouteEntry(
    { kind: 'route', pattern: '/projects/:id' },
    'project.tsx',
    { params: { id: '42' }, search: { compare: '7' } },
    loaderData,
    reader,
  )

  return { root, project }
}

/** Select a route below `routes`, as its view does in the browser. The members route is the default. */
function selectRoute(
  select: ModuleSelector<State>,
  { reader, routes, file = 'members.tsx' }: { reader: SelectionReader; routes?: RouteEntry[]; file?: string },
) {
  const store = createStore({ pathname: '/projects/42/members', pattern: '/projects/:id/members' })

  return createRouteSelection({
    file,
    select,
    reader,
    store,
    snapshot: undefined,
    inputs: noInputs,
    loaderData: {},
    data: {},
    routes,
  })
}

/** The error a selector threw on its last run. */
function thrownBy(select: { mock: { results: { type: string; value: unknown }[] } }) {
  const last = select.mock.results.at(-1)
  if (last?.type !== 'throw') throw new Error('Expected the selector to throw')

  return last.value
}

describe('a route selector’s routeData', () => {
  test('reads the params, search and loader data of the routes above it by their patterns', () => {
    const reader = createSelectionReader()
    const { root, project } = projectRoutes(reader)

    const source = selectRoute(
      (_state, { routeData }) => {
        const { params, search, loaderData } = routeData<Project>('/projects/:id')

        return {
          projectId: params.id,
          compare: search.compare,
          projectName: loaderData.name,
          user: routeData<Root>('/').loaderData.user,
        }
      },
      { reader, routes: [root, project] },
    )

    expect(source.getSnapshot()).toEqual({
      status: 'ready',
      data: { projectId: '42', compare: '7', projectName: 'Waypoint', user: 'Ada' },
    })
  })

  test('an index reads the layout that shares its pattern', () => {
    const reader = createSelectionReader()
    const root = createRouteEntry({ kind: 'layout', pattern: '/' }, 'root.tsx', noInputs, { user: 'Ada' }, reader)
    const project = createRouteEntry(
      { kind: 'layout', pattern: '/projects/:id' },
      'project.tsx',
      { params: { id: '42' }, search: {} },
      { name: 'Waypoint' },
      reader,
    )

    const source = selectRoute(
      (_state, { routeData }) => ({ projectName: routeData<Project>('/projects/:id').loaderData.name }),
      { reader, routes: [root, project], file: 'overview.tsx' },
    )

    expect(source.getSnapshot()).toEqual({ status: 'ready', data: { projectName: 'Waypoint' } })
  })

  test('a file that encloses itself twice at one pattern is read at its outermost occurrence', () => {
    const reader = createSelectionReader()
    const outer = createRouteEntry({ kind: 'layout', pattern: '/' }, 'frame.tsx', noInputs, { depth: 'outer' }, reader)
    const inner = createRouteEntry({ kind: 'layout', pattern: '/' }, 'frame.tsx', noInputs, { depth: 'inner' }, reader)

    const source = selectRoute((_state, { routeData }) => ({ depth: routeData<Frame>('/').loaderData.depth }), {
      reader,
      routes: [outer, inner],
    })

    expect(source.getSnapshot()).toEqual({ status: 'ready', data: { depth: 'outer' } })
  })

  test('a reused file’s selector sees only the routes above its outermost occurrence', () => {
    const reader = createSelectionReader()
    const { root, project } = projectRoutes(reader)
    const archive = createRouteEntry(
      { kind: 'route', pattern: '/projects/:id/archive' },
      'project.tsx',
      { params: { id: '42' }, search: {} },
      { name: 'Archive' },
      reader,
    )

    const select = vi.fn<ModuleSelector<State>>((_state, { routeData }) => ({
      projectName: routeData<Project>('/projects/:id').loaderData.name,
    }))

    // The inner occurrence of project.tsx has the outer one above it, but both share one selection.
    const source = selectRoute(select, { reader, routes: [root, project, archive], file: 'project.tsx' })

    expect(source.getSnapshot()).toEqual({ status: 'failed' })
    expect(thrownBy(select)).toHaveProperty(
      'message',
      'No enclosing route has the pattern "/projects/:id". Enclosing routes: "/" (root.tsx).',
    )
  })

  test('a pattern that a pathless layout shares with its parent is ambiguous', () => {
    const reader = createSelectionReader()
    const { root, project } = projectRoutes(reader)
    const frame = createRouteEntry({ kind: 'layout', pattern: '/projects/:id' }, 'frame.tsx', noInputs, {}, reader)

    const select = vi.fn<ModuleSelector<State>>((_state, { routeData }) => ({
      projectId: routeData<Project>('/projects/:id').params.id,
    }))
    const source = selectRoute(select, { reader, routes: [root, project, frame] })

    expect(source.getSnapshot()).toEqual({ status: 'failed' })
    expect(thrownBy(select)).toHaveProperty(
      'message',
      expect.stringContaining(
        'The pattern "/projects/:id" names more than one enclosing route: "/projects/:id" (project.tsx), ' +
          '"/projects/:id" (frame.tsx).',
      ),
    )
  })

  test('a route that renders only on the server keeps its data from the browser', () => {
    const reader = createSelectionReader()
    const { root } = projectRoutes(reader)
    const project: RouteEntry = { kind: 'route', pattern: '/projects/:id', file: 'project.server.tsx' }

    const select = vi.fn<ModuleSelector<State>>((_state, { routeData }) => ({
      projectId: routeData<Project>('/projects/:id').params.id,
    }))
    const source = selectRoute(select, { reader, routes: [root, project] })

    expect(source.getSnapshot()).toEqual({ status: 'failed' })
    expect(thrownBy(select)).toHaveProperty(
      'message',
      expect.stringContaining('The route "/projects/:id" renders only on the server'),
    )
  })

  test('a managed component’s selector can’t read route data', () => {
    const select = vi.fn<ModuleSelector<State>>((_state, { routeData }) => ({
      projectId: routeData<Project>('/projects/:id').params.id,
    }))
    const source = selectRoute(select, { reader: createSelectionReader() })

    expect(source.getSnapshot()).toEqual({ status: 'failed' })
    expect(thrownBy(select)).toHaveProperty(
      'message',
      'A managed component’s selector can’t read route data. Read it with useRouteData in its view.',
    )
  })

  test('waits for a deferred field of an enclosing route’s loader data that it reads', async () => {
    const reader = createSelectionReader()
    const update = deferred<string>()
    const { root, project } = projectRoutes(reader, { name: 'Waypoint', update: update.promise })

    const source = selectRoute(
      (_state, { routeData, read }) => ({ update: read(routeData<Project>('/projects/:id').loaderData.update) }),
      { reader, routes: [root, project] },
    )

    expect(source.getSnapshot().status).toBe('pending')

    update.resolve('Shipped')
    await setImmediate()

    expect(source.getSnapshot()).toEqual({ status: 'ready', data: { update: 'Shipped' } })
  })

  test('a rejected deferred field of an enclosing route is that route’s failure to retry', async () => {
    const reader = createSelectionReader()
    const update = deferred<string>()
    const { root, project } = projectRoutes(reader, { name: 'Waypoint', update: update.promise })

    const source = selectRoute(
      (_state, { routeData, read }) => ({ update: read(routeData<Project>('/projects/:id').loaderData.update) }),
      { reader, routes: [root, project] },
    )

    expect(source.getSnapshot().status).toBe('pending')

    update.reject(new Error('The update feed is down'))
    await setImmediate()

    expect(source.getSnapshot()).toEqual({ status: 'failed', retryable: true })
  })
})

describe('a route entry', () => {
  test('describes a client route with its inputs and its original loader record', () => {
    const reader = createSelectionReader()
    const update = Promise.resolve('Shipped')
    const loaderData = { name: 'Waypoint', update }

    const entry = createRouteEntry(
      { kind: 'route', pattern: '/projects/:id' },
      'project.tsx',
      { params: { id: '42' }, search: { compare: '7' } },
      loaderData,
      reader,
    )

    expect(entry).toEqual({
      kind: 'route',
      pattern: '/projects/:id',
      file: 'project.tsx',
      record: { params: { id: '42' }, search: { compare: '7' }, loaderData },
    })
    expect(entry.record?.loaderData).toBe(loaderData)
    expect(entry.record?.loaderData.update).toBe(update)
  })

  test('names its route’s file as the producer of its deferred fields', () => {
    const reader = createSelectionReader()
    const update = deferred<string>().promise

    createRouteEntry({ kind: 'route', pattern: '/projects/:id' }, 'project.tsx', noInputs, { update }, reader)

    // A selector below reads the same Promise through the same reader, and its own record doesn't claim it.
    createRouteSelection({
      file: 'members.tsx',
      select: () => ({}),
      reader,
      store: createStore({ pathname: '/projects/42/members', pattern: '/projects/:id/members' }),
      snapshot: undefined,
      inputs: noInputs,
      loaderData: { update },
      data: {},
    })

    expect(reader.track(update)?.producer).toBe('project.tsx')
  })
})

describe('the view', () => {
  test('of a route without a selector renders the same data for its whole delivery', () => {
    const rendered = { data: { name: 'Waypoint' }, loaderData: { name: 'Waypoint' } }
    const view = fixedRouteView(rendered)
    const notify = vi.fn()

    const stop = view.subscribe(notify)
    stop()

    expect(view.getSnapshot()).toBe(rendered)
    expect(view.getSnapshot()).toBe(view.getSnapshot())
    expect(view.getServerSnapshot()).toBe(rendered)
    expect(notify).not.toHaveBeenCalled()
  })

  /** Select the project route's title from Redux, as its view does in the browser. */
  function projectSelection(options: { field?: Promise<string> } = {}) {
    const store = createStore({ pathname: '/projects/42', pattern: '/projects/:id' })
    const loaderData = { name: 'Waypoint', ...(options.field ? { field: options.field } : {}) }
    const data = { title: 'Waypoint' }

    const select: ModuleSelector<State> = (state, { loaderData, read }) =>
      state.revision > 0 && loaderData.field ? { title: read(loaderData.field) } : { title: state.title }

    const selection = createRouteSelection({
      file: 'project.tsx',
      select,
      reader: createSelectionReader(),
      store,
      snapshot: undefined,
      inputs: { params: { id: '42' }, search: {} },
      loaderData,
      data,
    })

    return { store, selection, loaderData, data }
  }

  test('of a selected route follows its selection as Redux changes', () => {
    const { store, selection, loaderData, data } = projectSelection()
    const view = selectedRouteView(selection, loaderData, () => undefined, false)
    const notify = vi.fn()
    const stop = view.subscribe(notify)

    try {
      const first = view.getSnapshot()
      expect(first).toEqual({ data, loaderData })
      expect(first).toBe(view.getServerSnapshot())

      store.dispatch({ type: 'rename', title: 'Local 42' })

      expect(notify).toHaveBeenCalledOnce()
      const renamed = view.getSnapshot()
      expect(renamed).toEqual({ data: { title: 'Local 42' }, loaderData })
      expect(renamed.loaderData).toBe(loaderData)
      expect(view.getSnapshot()).toBe(renamed)

      // A change the selection doesn't read keeps the view's snapshot.
      store.dispatch({ type: 'other' })
      expect(view.getSnapshot()).toBe(renamed)
    } finally {
      stop()
    }
  })

  test('of a selected route keeps the server render’s data for hydration after the store changes', () => {
    const { store, selection, loaderData, data } = projectSelection()
    const view = selectedRouteView(selection, loaderData, () => undefined, false)

    store.dispatch({ type: 'rename', title: 'Local 42' })

    expect(view.getSnapshot().data).toEqual({ title: 'Local 42' })
    expect(view.getServerSnapshot()).toEqual({ data, loaderData })
  })

  test('of a selected route renders its current selection on the server during discovery', () => {
    const { store, selection, loaderData } = projectSelection()
    const view = selectedRouteView(selection, loaderData, () => undefined, true)

    store.dispatch({ type: 'rename', title: 'Local 42' })

    expect(view.getServerSnapshot()).toEqual({ data: { title: 'Local 42' }, loaderData })
    expect(view.getServerSnapshot()).toBe(view.getSnapshot())
  })

  test('of a pending selection shows the data it last showed', () => {
    const { store, selection, loaderData } = projectSelection({ field: deferred<string>().promise })
    const view = selectedRouteView(selection, loaderData, () => undefined, false)

    store.dispatch({ type: 'rename', title: 'Local 42' })
    const shown = view.getSnapshot()

    store.dispatch({ type: 'revise' })

    expect(selection.getSnapshot().status).toBe('pending')
    expect(view.getSnapshot()).toBe(shown)
  })

  test('of a pending selection shows the fields its refresh kept', () => {
    const { store, selection, loaderData } = projectSelection({ field: deferred<string>().promise })
    const kept: RenderedData = { data: { title: 'Before the refresh' }, loaderData: { name: 'Before the refresh' } }
    const view = selectedRouteView(selection, loaderData, () => kept, false)

    store.dispatch({ type: 'revise' })

    expect(selection.getSnapshot().status).toBe('pending')
    expect(view.getSnapshot()).toBe(kept)
  })
})

/** Render `children` below a route, with the view its components read, if it has one. */
function below(route: RouteEntry, view: RouteView | undefined, children: ReactNode) {
  return createElement(RouteDataProvider, { route, view, children })
}

/** The project page's root layout and project route, each with a view that renders its delivered data. */
function projectPage(loaderData: Record<string, unknown> = { name: 'Waypoint' }) {
  const reader = createSelectionReader()
  const { root, project } = projectRoutes(reader, loaderData)
  const rootView = fixedRouteView({ data: { user: 'Ada' }, loaderData: { user: 'Ada' } })
  const projectView = fixedRouteView({ data: { title: 'Waypoint 42' }, loaderData })

  return {
    reader,
    root,
    project,
    render: (children: ReactNode) => renderToStaticMarkup(below(root, rootView, below(project, projectView, children))),
  }
}

function ProjectSummary() {
  const { params, search, data, loaderData } = useRouteData<Project>('/projects/:id')
  const { user } = useRouteData<Root>('/').loaderData

  return createElement(
    'p',
    null,
    `${user} reads ${data.title} (${loaderData.name}), project ${params.id} compared with ${search.compare}`,
  )
}

describe('useRouteData', () => {
  test('reads the params, search, data and loader data of the enclosing route its pattern names', () => {
    const { render } = projectPage()

    expect(render(createElement(ProjectSummary))).toBe(
      '<p>Ada reads Waypoint 42 (Waypoint), project 42 compared with 7</p>',
    )
  })

  test('reads a deferred field as the same Promise the route received', () => {
    const update = Promise.resolve('Shipped')
    const { render } = projectPage({ name: 'Waypoint', update })
    let read: RouteData<Project> | undefined

    function LatestUpdate() {
      read = useRouteData<Project>('/projects/:id')
      return null
    }

    render(createElement(LatestUpdate))

    expect(read?.loaderData.update).toBe(update)
  })

  test('a component inside an index reads the route that shares the index’s pattern', () => {
    const { reader, render } = projectPage()
    const overview = createRouteEntry(
      { kind: 'index', pattern: '/projects/:id' },
      'overview.tsx',
      { params: { id: '42' }, search: {} },
      { name: 'Overview' },
      reader,
    )
    const overviewView = fixedRouteView({ data: { title: 'Overview' }, loaderData: { name: 'Overview' } })

    expect(render(below(overview, overviewView, createElement(ProjectSummary)))).toBe(
      '<p>Ada reads Waypoint 42 (Waypoint), project 42 compared with 7</p>',
    )
  })

  test('nested routes add themselves below the routes that enclose them', () => {
    const { render } = projectPage()

    function EnclosingFiles() {
      return createElement(
        'p',
        null,
        useEnclosingRoutes()
          .map((route) => route.file)
          .join(' > '),
      )
    }

    expect(render(createElement(EnclosingFiles))).toBe('<p>root.tsx &gt; project.tsx</p>')
  })

  test('renders the data the route rendered on the server, even after the store changes', () => {
    const reader = createSelectionReader()
    const { root, project } = projectRoutes(reader)
    const store = createStore({ pathname: '/projects/42', pattern: '/projects/:id' })
    const loaderData = { name: 'Waypoint' }

    const selection = createRouteSelection({
      file: 'project.tsx',
      select: (state: State) => ({ title: state.title }),
      reader,
      store,
      snapshot: undefined,
      inputs: { params: { id: '42' }, search: { compare: '7' } },
      loaderData,
      data: { title: 'Waypoint' },
      routes: [root],
    })
    const view = selectedRouteView(selection, loaderData, () => undefined, false)

    function ProjectTitle() {
      return createElement('h2', null, useRouteData<Project>('/projects/:id').data.title)
    }

    store.dispatch({ type: 'rename', title: 'Local 42' })

    expect(view.getSnapshot().data).toEqual({ title: 'Local 42' })
    expect(renderToStaticMarkup(below(project, view, createElement(ProjectTitle)))).toBe('<h2>Waypoint</h2>')
  })

  test('throws when no enclosing route has the pattern', () => {
    const { render } = projectPage()

    function TeamName() {
      useRouteData<Project>('/teams/:id')
      return null
    }

    expect(() => render(createElement(TeamName))).toThrow(
      'No enclosing route has the pattern "/teams/:id". Enclosing routes: "/" (root.tsx), ' +
        '"/projects/:id" (project.tsx).',
    )
  })

  test('throws when routes of different files share the pattern', () => {
    const { reader, render } = projectPage()
    const frame = createRouteEntry({ kind: 'layout', pattern: '/projects/:id' }, 'frame.tsx', noInputs, {}, reader)
    const frameView = fixedRouteView({ data: {}, loaderData: {} })

    expect(() => render(below(frame, frameView, createElement(ProjectSummary)))).toThrow(
      'The pattern "/projects/:id" names more than one enclosing route: "/projects/:id" (project.tsx), ' +
        '"/projects/:id" (frame.tsx).',
    )
  })

  test('throws when the route renders only on the server', () => {
    const project: RouteEntry = { kind: 'route', pattern: '/projects/:id', file: 'project.server.tsx' }

    expect(() => renderToStaticMarkup(below(project, undefined, createElement(ProjectSummary)))).toThrow(
      'The route "/projects/:id" renders only on the server, so code that runs in the browser can’t read its data.',
    )
  })

  test('throws when the route hasn’t rendered a view for the components below it', () => {
    const { project } = projectRoutes(createSelectionReader())

    expect(() => renderToStaticMarkup(below(project, undefined, createElement(ProjectSummary)))).toThrow(
      'The route "/projects/:id" hasn’t rendered its view here.',
    )
  })
})
