import type { ReactNode } from 'react'

import type { SelectArgs } from '../../src/index'

import { setImmediate } from 'node:timers/promises'
import { createElement, Suspense, use } from 'react'
import { useSelector, useStore } from 'react-redux'
import { expect, test, vi } from 'vitest'

import { expectConsoleError } from '../../../../test/expected-console-error'
import { defineRoutes, index, layout, route } from '../../src/index'
import { createDocumentHandler } from '../fixtures/document'
import { visits } from '../fixtures/visits'
import { createVisitsStore } from '../fixtures/visits-store'
import { deferred, readDocument } from '../helpers/async'

test('a reused module shares its loader while each matched node presents the current selection', async () => {
  const reveal = deferred<string>()
  const store = createVisitsStore()
  const loader = vi.fn(() => ({ label: 'Visits' }))

  const handle = createDocumentHandler(
    defineRoutes([layout('shared', [layout('middle', [index('shared')])])]),
    {
      shared: {
        loader,
        select(state: ReturnType<typeof store.getState>, { loaderData }) {
          return { label: `${loaderData.label}: ${state.visits}` }
        },

        default: ({ data, children }) => createElement('section', null, createElement('p', null, data.label), children),
      },

      middle: {
        loader: () => ({ title: reveal.promise }),
        Pending: () => createElement('p', null, 'Waiting for middle layout'),
        ErrorBoundary: () => null,
        default: ({ children }) => children,
      },
    },
    () => store,
  )

  const read = readDocument(await handle(new Request('https://example.com/')))
  expect(await read('Waiting for middle layout')).toContain('<p>Visits: 0</p>')

  store.dispatch(visits.actions.increment())
  reveal.resolve('Ready')

  expect(await read()).toContain('<p>Visits: 1</p>')
  expect(loader).toHaveBeenCalledOnce()
})

test('overlapping streams keep the loader store through Pending, ErrorBoundary and default rendering', async () => {
  const failure = new Error('second failed')
  expectConsoleError('Module "page" failed.', failure)

  const first = deferred<string>()
  const second = deferred<string>()
  const stores = new Map<string, unknown>()
  const renderedStores = new Set<unknown>()

  function useRequestPath() {
    const store = useStore()
    const path = useSelector((state: { waypoint: { pathname: string } }) => state.waypoint.pathname)

    expect(store).toBe(stores.get(path))
    renderedStores.add(store)

    return path
  }

  const handle = createDocumentHandler(defineRoutes([route(':name', 'page')]), {
    page: {
      loader({ request, params, store }) {
        stores.set(new URL(request.url).pathname, store)

        return { label: params.name === 'first' ? first.promise : second.promise }
      },

      Pending: () => createElement('p', null, `Pending ${useRequestPath()}`),
      ErrorBoundary: () => createElement('p', null, `Failed ${useRequestPath()}`),
      default: ({ data }) => createElement('p', null, `${data.label} ${useRequestPath()}`),
    },
  })

  const readFirst = readDocument(await handle(new Request('https://example.com/first')))
  await readFirst('Pending /first')

  const readSecond = readDocument(await handle(new Request('https://example.com/second')))
  await readSecond('Pending /second')

  second.reject(failure)
  expect(await readSecond()).toContain('<p>Failed /second</p>')

  first.resolve('Ready')
  expect(await readFirst()).toContain('<p>Ready /first</p>')
  expect(renderedStores.size).toBe(2)
})

test.each(['read', 'return'] as const)(
  'waits for a selected dependency via %s and ignores unused loader promises',
  async (mode) => {
    const title = deferred<string>()
    const ignored = deferred<string>()
    const raw = { title: title.promise, unused: deferred<string>().promise, failed: ignored.promise }

    const handle = createDocumentHandler(defineRoutes([route(':id', 'page')]), {
      page: {
        loader: () => raw,
        select(_state: unknown, { loaderData, read, params }: SelectArgs<{ loader: () => typeof raw }>) {
          return { id: params.id, label: mode === 'read' ? read(loaderData.title) : loaderData.title }
        },

        Pending: () => createElement('p', null, 'Preparing selection'),
        ErrorBoundary: () => createElement('p', null, 'Selection failed'),
        default({ data, loaderData }) {
          expect(loaderData).toBe(raw)
          expect(loaderData.title).toBe(title.promise)

          return createElement('h1', null, `${data.id}: ${data.label}`)
        },
      },
    })

    const read = readDocument(await handle(new Request('https://example.com/a%2Fb')))
    await read('<p>Preparing selection</p>')

    ignored.reject(new Error('Unused private failure'))
    await setImmediate()

    title.resolve('Ready')
    const later = await read()

    expect(later).toContain('<h1>a/b: Ready</h1>')
    expect(later).not.toContain('Selection failed')
    expect(later).not.toContain('Unused private failure')
  },
)

test('reselects current Redux state while suspended and ignores a superseded dependency failure', async () => {
  const oldTitle = deferred<string>()
  const store = createVisitsStore()

  const handle = createDocumentHandler(
    defineRoutes([index('home')]),
    {
      home: {
        select(state: ReturnType<typeof store.getState>, { read }: SelectArgs<{}>) {
          return { label: state.visits ? `Visits: ${state.visits}` : read(oldTitle.promise) }
        },
        Pending: () => createElement('p', null, 'Waiting for title'),
        ErrorBoundary: () => createElement('p', null, 'Title failed'),
        default: ({ data }) => createElement('h1', null, data.label),
      },
    },
    () => store,
  )

  const read = readDocument(await handle(new Request('https://example.com/')))
  await read('Waiting for title')

  store.dispatch(visits.actions.increment())
  oldTitle.reject(new Error('Stale private failure'))
  const later = await read()

  expect(later).toContain('<h1>Visits: 1</h1>')
  expect(later).not.toContain('Title failed')

  await setImmediate()
})

test('a delayed first render gets the same Redux snapshot through selected data and useSelector', async () => {
  const parent = deferred<string>()
  const store = createVisitsStore()
  type State = ReturnType<typeof store.getState>

  const handle = createDocumentHandler(
    defineRoutes([layout('shell', [index('page')])]),
    {
      shell: {
        // A deferred field, so the dispatch comes after the shell's Pending view is sent.
        loader: ({ store }) => ({
          title: parent.promise.then((title) => {
            store.dispatch(visits.actions.increment())

            return title
          }),
        }),

        select: (_state: State, { loaderData, read }) => ({ title: read(loaderData.title) }),
        Pending: () => createElement('p', null, 'Preparing shell'),
        default: ({ children }) => createElement('main', null, children),
      },

      page: {
        select: (state: State) => ({ count: state.visits }),
        default: ({ data }) => {
          const count = useSelector((state: State) => state.visits)

          return createElement('p', null, `Selected ${data.count}, hook ${count}`)
        },
      },
    },
    () => store,
  )

  const read = readDocument(await handle(new Request('https://example.com/')))
  await read('Preparing shell')

  parent.resolve('Ready')

  expect(await read()).toContain('<p>Selected 1, hook 1</p>')
})

test('a default component retrying native use keeps selected props and hooks on its presentation snapshot', async () => {
  const reveal = deferred<string>()
  const store = createVisitsStore()
  type State = ReturnType<typeof store.getState>

  const handle = createDocumentHandler(
    defineRoutes([layout('shell', [index('page')])]),
    {
      shell: {
        select: (state: State) => ({ count: state.visits }),
        Pending: () => createElement('p', null, 'Waiting for shell'),
        default({ data, children }) {
          use(reveal.promise)
          const count = useSelector((state: State) => state.visits)

          return createElement(
            'main',
            null,
            createElement('p', null, `Selected ${data.count}, hook ${count}`),
            children,
          )
        },
      },

      page: {
        default() {
          const count = useSelector((state: State) => state.visits)

          return createElement('p', null, `First child render: ${count}`)
        },
      },
    },
    () => store,
  )

  const read = readDocument(await handle(new Request('https://example.com/')))
  await read('Waiting for shell')

  store.dispatch(visits.actions.increment())
  reveal.resolve('Ready')

  const html = await read()

  expect(html).toContain('<p>Selected 0, hook 0</p>')
  expect(html).toContain('<p>First child render: 1</p>')
})

test('an initially ready child can suspend at its own Pending before its first render', async () => {
  const parent = deferred<string>()
  const updated = deferred<string>()
  const store = createVisitsStore()

  const handle = createDocumentHandler(
    defineRoutes([layout('shell', [index('page')])]),
    {
      shell: {
        loader: () => ({ title: parent.promise }),
        Pending: () => createElement('p', null, 'Preparing shell'),
        default: ({ children }) => createElement('main', null, createElement('h1', null, 'Shell'), children),
      },

      page: {
        select: (state: ReturnType<typeof store.getState>) => ({ title: state.visits ? updated.promise : 'Original' }),
        Pending: () => createElement('p', null, 'Preparing updated title'),
        ErrorBoundary: () => null,
        default: ({ data }) => createElement('h2', null, data.title),
      },
    },
    () => store,
  )

  const read = readDocument(await handle(new Request('https://example.com/')))
  await read('Preparing shell')

  store.dispatch(visits.actions.increment())
  parent.resolve('Ready')

  const shell = await read('Preparing updated title')
  expect(shell).toContain('<h1>Shell</h1>')
  expect(shell).not.toContain('Original')

  updated.resolve('Updated title')

  expect(await read()).toContain('<h2>Updated title</h2>')
})

test('a newly rejected child selection reaches its inherited ErrorBoundary before the owner reveals', async () => {
  const reason = new Error('private title failure')
  expectConsoleError('Module "page" failed.', reason)

  const parent = deferred<string>()
  const failure = deferred<string>()
  const store = createVisitsStore()

  const handle = createDocumentHandler(
    defineRoutes([layout('shell', [index('page')])]),
    {
      shell: {
        loader: () => ({ title: parent.promise }),
        Pending: () => createElement('p', null, 'Preparing shell'),
        ErrorBoundary: () => createElement('p', null, 'Shell unavailable'),
        default: ({ children }) => createElement('main', null, createElement('h1', null, 'Shell ready'), children),
      },

      page: {
        loader: () => ({ updated: failure.promise }),
        select(
          state: ReturnType<typeof store.getState>,
          { loaderData, read }: SelectArgs<{ loader: () => { updated: Promise<string> } }>,
        ) {
          return { title: state.visits ? read(loaderData.updated) : 'Original' }
        },

        default: ({ data }) => createElement('h2', null, data.title),
      },
    },
    () => store,
  )

  const read = readDocument(await handle(new Request('https://example.com/')))
  await read('Preparing shell')

  failure.reject(reason)
  await setImmediate()
  store.dispatch(visits.actions.increment())

  const later = await read()

  parent.resolve('Ready')

  expect(later).toContain('<p>Shell unavailable</p>')
  expect(later).not.toContain('Shell ready')
  expect(later).not.toContain('Original')
  expect(later).not.toContain('private title failure')
})

test('a child first reached behind native Suspense uses its inherited ErrorBoundary inside the streamed layout', async () => {
  const failure = new Error('private failure at presentation')
  expectConsoleError('Module "page" failed.', failure)

  const reveal = deferred<string>()
  const store = createVisitsStore()

  function DelayedChildren({ children }: { children: ReactNode }) {
    use(reveal.promise)

    return children
  }

  const handle = createDocumentHandler(
    defineRoutes([layout('shell', [index('page')])]),
    {
      shell: {
        default: ({ children }) =>
          createElement(
            'main',
            null,
            createElement('h1', null, 'Projects'),
            createElement(Suspense, { fallback: 'Waiting for section' }, createElement(DelayedChildren, { children })),
          ),
        ErrorBoundary: () => createElement('p', null, 'Section unavailable'),
      },

      page: {
        select(state: ReturnType<typeof store.getState>) {
          if (state.visits) throw failure
          return { label: 'Original' }
        },

        default: ({ data }) => createElement('p', null, data.label),
      },
    },
    () => store,
  )

  const read = readDocument(await handle(new Request('https://example.com/')))
  expect(await read('Waiting for section')).toContain('<h1>Projects</h1>')

  store.dispatch(visits.actions.increment())
  reveal.resolve('Ready')
  const later = await read()

  expect(later).toContain('<p>Section unavailable</p>')
  expect(later).not.toContain('Original')
  expect(later).not.toContain('private failure')
})
