import type { ReactNode } from 'react'

import type { SelectArgs } from '../src/index'

import { setImmediate } from 'node:timers/promises'
import { createElement, Suspense, use } from 'react'
import { useSelector, useStore } from 'react-redux'
import { expect, test, vi } from 'vitest'

import { defineRoutes, index, layout, route } from '../src/index'
import { createDocumentHandler } from '../src/server/document'
import { prepareStore } from '../src/store'
import { visits } from './fixtures/visits'

function deferred<T>() {
  let resolve!: (value: T) => void
  let reject!: (error: Error) => void
  const promise = new Promise<T>((onResolve, onReject) => {
    resolve = onResolve
    reject = onReject
  })
  return { promise, resolve, reject }
}

/** Consume the shell through a visible marker, then resume the same reader for later HTML. */
function readDocument(response: Response) {
  if (!response.body) throw new Error('Expected a document body')
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  return async (marker?: string) => {
    let html = ''
    while (!marker || !html.includes(marker)) {
      const { done, value } = await reader.read()
      if (done) {
        if (marker) throw new Error(`Document ended before "${marker}": ${html}`)
        break
      }
      html += value
    }
    return html
  }
}

test('streams ready parent HTML and local Pending before rendering a resolved child', async () => {
  const field = deferred<string>()
  const raw = { label: field.promise }
  const loader = vi.fn(() => raw)
  const handle = createDocumentHandler(defineRoutes([layout('shell', [route(':id', 'page', [index('page')])])]), {
    shell: { default: ({ children }) => createElement('main', null, createElement('h1', null, 'Projects'), children) },
    page: {
      loader,
      Pending: ({ params }) => createElement('p', null, `Loading ${params.id}`),
      Error: () => createElement('p', null, 'Unavailable'),
      default: ({ data, loaderData, children }) => {
        expect(loaderData).toBe(raw)
        expect(loaderData.label).toBe(field.promise)
        return createElement('section', null, createElement('h2', null, data.label), children)
      },
    },
  })

  const response = await handle(new Request('https://example.com/a%2Fb'))
  const read = readDocument(response)
  const shell = await read('<p>Loading a/b</p>')
  expect(response.status).toBe(200)
  expect(shell).toContain('<h1>Projects</h1>')
  expect(shell).not.toContain('<h2>')

  field.resolve('Ready project')
  expect((await read()).match(/<h2>Ready project<\/h2>/g)).toHaveLength(2)
  expect(loader).toHaveBeenCalledOnce()
})

test('a synchronously available module renders without its pending presentation', async () => {
  const pending = vi.fn(() => createElement('p', null, 'Pending page'))
  const handle = createDocumentHandler(defineRoutes([index('page')]), {
    page: {
      loader: () => ({ title: 'Ready' }),
      Pending: pending,
      Error: () => null,
      default: ({ data }) => createElement('h1', null, data.title),
    },
  })

  const response = await handle(new Request('https://example.com/'))
  const html = await response.text()
  expect(html).toContain('<h1>Ready</h1>')
  expect(html).not.toContain('Pending page')
})

test('a reused module shares its loader while each matched node presents the current selection', async () => {
  const reveal = deferred<string>()
  const store = prepareStore({ reducer: { visits: visits.reducer } })({ pathname: '/', pattern: '/' })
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
        Error: () => null,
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

test('a child with its own Error can still suspend to a parent Pending', async () => {
  const title = deferred<string>()
  const handle = createDocumentHandler(defineRoutes([layout('shell', [index('home')])]), {
    shell: {
      default: ({ children }) => createElement('main', null, children),
      Pending: () => createElement('p', null, 'Preparing home'),
    },
    home: {
      loader: () => ({ title: title.promise }),
      Error: () => createElement('p', null, 'Home unavailable'),
      default: ({ data }) => createElement('h1', null, data.title),
    },
  })

  const read = readDocument(await handle(new Request('https://example.com/')))
  await read('<p>Preparing home</p>')
  title.resolve('Home')
  expect(await read()).toContain('<h1>Home</h1>')
})

test.each(['loader', 'field'] as const)('streams a safe local error after a late %s failure', async (stage) => {
  const work = deferred<string>()
  const page = vi.fn(() => createElement('h1', null, 'Default page'))
  const handle = createDocumentHandler(defineRoutes([layout('shell', [route(':id', 'child')])]), {
    shell: { default: ({ children }) => createElement('main', null, createElement('h1', null, 'Shell'), children) },
    child: {
      loader: () => (stage === 'loader' ? work.promise.then((label) => ({ label })) : { label: work.promise }),
      Pending: () => createElement('p', null, 'Loading child'),
      Error: ({ error, params }) => {
        expect(Object.keys(error)).toEqual(['message'])
        return createElement('p', null, `Unavailable ${params.id}: ${error.message}`)
      },
      default: page,
    },
  })

  const response = await handle(new Request('https://example.com/messages'))
  const read = readDocument(response)
  expect(await read('Loading child')).toContain('<h1>Shell</h1>')
  work.reject(new Error('private database failure'))
  const later = await read()
  expect(later).toContain('Unavailable messages:')
  expect(later).not.toContain('private database failure')
  expect(page).not.toHaveBeenCalled()
})

test('a child without presentations uses the nearest enclosing Pending and Error', async () => {
  const field = deferred<string>()
  const handle = createDocumentHandler(defineRoutes([layout('outer', [layout('inner', [index('page')])])]), {
    outer: {
      default: ({ children }) => createElement('main', null, createElement('h1', null, 'Outer shell'), children),
      Pending: () => createElement('p', null, 'Outer pending'),
      Error: () => createElement('p', null, 'Outer error'),
    },
    inner: {
      default: ({ children }) => createElement('section', null, createElement('h2', null, 'Inner layout'), children),
      Pending: () => createElement('p', null, 'Inner pending'),
      Error: () => createElement('p', null, 'Inner error'),
    },
    page: { loader: () => ({ title: field.promise }), default: ({ data }) => createElement('p', null, data.title) },
  })

  const read = readDocument(await handle(new Request('https://example.com/')))
  const shell = await read('Inner pending')
  expect(shell).toContain('Outer shell')
  expect(shell).not.toContain('Inner layout')
  expect(shell).not.toContain('Outer pending')
  field.reject(new Error('private service failure'))
  const later = await read()
  expect(later).toContain('<p>Inner error</p>')
  expect(later).not.toContain('Outer error')
})

test('an unowned loader failure produces a safe root document with status 500', async () => {
  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: {
      loader: () => {
        throw new Error('secret token from upstream')
      },
      default: () => createElement('p', null, 'Success'),
    },
  })
  const response = await handle(new Request('https://example.com/'))
  expect(response.status).toBe(500)
  expect(response.headers.get('content-type')).toMatch(/^text\/html/i)
  const html = await response.text()
  expect(html).toMatch(/<!DOCTYPE html>/i)
  expect(html).not.toContain('secret token')
  expect(html).not.toContain('Success')
})

test('overlapping streams keep the loader store through Pending, Error and default rendering', async () => {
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
      Error: () => createElement('p', null, `Failed ${useRequestPath()}`),
      default: ({ data }) => createElement('p', null, `${data.label} ${useRequestPath()}`),
    },
  })

  const readFirst = readDocument(await handle(new Request('https://example.com/first')))
  await readFirst('Pending /first')
  const readSecond = readDocument(await handle(new Request('https://example.com/second')))
  await readSecond('Pending /second')

  second.reject(new Error('second failed'))
  expect(await readSecond()).toContain('<p>Failed /second</p>')
  first.resolve('Ready')
  expect(await readFirst()).toContain('<p>Ready /first</p>')
  expect(renderedStores.size).toBe(2)
})

test('a nested promise can suspend within an ordinary React component boundary', async () => {
  const details = deferred<string>()
  function Details({ value }: { value: Promise<string> }) {
    return createElement('small', null, use(value))
  }

  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: {
      loader: () => ({ nested: { details: details.promise } }),
      default: ({ data }) =>
        createElement(
          'main',
          null,
          createElement('h1', null, 'Home'),
          createElement(
            Suspense,
            { fallback: createElement('p', null, 'Loading details') },
            createElement(Details, { value: data.nested.details }),
          ),
        ),
    },
  })

  const read = readDocument(await handle(new Request('https://example.com/')))
  expect(await read('Loading details')).toContain('<h1>Home</h1>')
  details.resolve('Additional details')
  expect(await read()).toContain('<small>Additional details</small>')
})

test('aborting a request ends its stream with late loader field rejections still observed', async () => {
  const controller = new AbortController()
  const field = deferred<string>()
  const handle = createDocumentHandler(defineRoutes([layout('shell', [index('page')])]), {
    shell: { default: ({ children }) => createElement('main', null, children) },
    page: {
      loader: () => ({ content: field.promise }),
      default: ({ data }) => createElement('p', null, data.content),
      Pending: () => createElement('p', null, 'Waiting'),
      Error: () => null,
    },
  })

  const response = await handle(new Request('https://example.com/', { signal: controller.signal }))
  const read = readDocument(response)
  await read('Waiting')
  const ended = read().catch(() => {})
  controller.abort()
  await ended
  field.reject(new Error('work settled after abort'))
  await setImmediate()
})

test('a Pending-only module retains the streamed shell and receives a safe fallback on late failure', async () => {
  const field = deferred<string>()
  const handle = createDocumentHandler(defineRoutes([layout('shell', [index('page')])]), {
    shell: { default: ({ children }) => createElement('main', null, 'Enclosing layout', children) },
    page: {
      loader: () => ({ label: field.promise }),
      Pending: () => createElement('p', null, 'Waiting for page'),
      default: ({ data }) => createElement('p', null, data.label),
    },
  })
  const response = await handle(new Request('https://example.com/'))
  const read = readDocument(response)
  expect(response.status).toBe(200)
  expect(await read('Waiting for page')).toContain('Enclosing layout')
  field.reject(new Error('private failure after shell'))
  const tail = await read()
  expect(tail).toContain('<h1>Internal Server Error</h1>')
  expect(tail).not.toContain('private failure after shell')
})

test('observes a child field rejection even when its parent error presentation omits the child', async () => {
  const child = deferred<string>()
  const renderChild = vi.fn(() => null)
  const handle = createDocumentHandler(defineRoutes([layout('shell', [index('page')])]), {
    shell: {
      loader: () => Promise.reject(new Error('parent failed')),
      default: ({ children }) => children,
      Error: () => createElement('p', null, 'Layout unavailable'),
    },
    page: { loader: () => ({ content: child.promise }), default: renderChild },
  })
  const html = await (await handle(new Request('https://example.com/'))).text()
  expect(html).toContain('Layout unavailable')
  expect(renderChild).not.toHaveBeenCalled()
  child.reject(new Error('child failed later'))
  await setImmediate()
})

test('a render exception in the document shell produces a safe root failure', async () => {
  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: {
      default() {
        throw new Error('private render failure')
      },
      Error: () => createElement('p', null, 'Loader failed'),
    },
  })
  const response = await handle(new Request('https://example.com/'))
  expect(response.status).toBe(500)
  const html = await response.text()
  expect(html).toContain('<h1>Internal Server Error</h1>')
  expect(html).not.toContain('private render failure')
  expect(html).not.toContain('Loader failed')
})

test('a late unowned failure wakes an enclosing module still waiting for its own loader', async () => {
  const child = deferred<string>()
  const parent = deferred<string>()
  const handle = createDocumentHandler(defineRoutes([layout('parent', [index('child')])]), {
    parent: {
      loader: () => ({ label: parent.promise }),
      Pending: () => createElement('p', null, 'Waiting for parent'),
      default: ({ children }) => children,
    },
    child: { loader: () => ({ title: child.promise }), default: () => null },
  })
  const read = readDocument(await handle(new Request('https://example.com/')))
  await read('Waiting for parent')
  child.reject(new Error('Private child error'))
  try {
    expect(await read()).toContain('<h1>Internal Server Error</h1>')
  } finally {
    parent.resolve('late')
  }
})

test('an unexpected render exception after the shell terminates delivery safely', async () => {
  const field = deferred<string>()
  const handle = createDocumentHandler(defineRoutes([index('page')]), {
    page: {
      loader: () => ({ title: field.promise }),
      Pending: () => createElement('p', null, 'Waiting'),
      Error: () => createElement('p', null, 'Loader failed'),
      default() {
        throw new Error('private component exception')
      },
    },
  })
  const read = readDocument(await handle(new Request('https://example.com/')))
  await read('Waiting')
  field.resolve('Ready')
  await expect(read()).rejects.toThrow('Document rendering failed')
})

test('request cancellation interrupts rendering before a suspended shell is ready', async () => {
  const field = deferred<string>()
  const controller = new AbortController()
  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: {
      loader: () => ({ title: field.promise }),
      default: ({ data }) => createElement('h1', null, data.title),
    },
  })
  const response = handle(new Request('https://example.com/', { signal: controller.signal }))
  await setImmediate()
  controller.abort()
  await expect(response).rejects.toThrow()
  field.reject(new Error('loader finished after cancellation'))
  await setImmediate()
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
        Error: () => createElement('p', null, 'Selection failed'),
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
  const store = prepareStore({ reducer: { visits: visits.reducer } })({ pathname: '/', pattern: '/' })
  const handle = createDocumentHandler(
    defineRoutes([index('home')]),
    {
      home: {
        select(state: ReturnType<typeof store.getState>, { read }: SelectArgs<{}>) {
          return { label: state.visits ? `Visits: ${state.visits}` : read(oldTitle.promise) }
        },
        Pending: () => createElement('p', null, 'Waiting for title'),
        Error: () => createElement('p', null, 'Title failed'),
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

test.each(['throw', 'read', 'return'] as const)(
  'handles a selector %s failure with the nearest safe Error presentation',
  async (mode) => {
    const reason = new Error('private selection details')
    const handle = createDocumentHandler(defineRoutes([layout('outer', [index('home')])]), {
      outer: {
        Error: () => createElement('p', null, 'Outer failure'),
        default: ({ children }) => createElement('main', null, children),
      },
      home: {
        loader: () => ({ title: Promise.reject(reason) }),
        select(_state, { read, loaderData }) {
          if (mode === 'throw') throw reason
          return { label: mode === 'read' ? read(loaderData.title) : loaderData.title }
        },
        Error: ({ error }) => createElement('p', null, `Local failure: ${error.message}`),
        default: () => createElement('h1', null, 'Selected content'),
      },
    })

    const response = await handle(new Request('https://example.com/'))
    const html = await response.text()
    expect(html).toContain('Local failure:')
    expect(html).not.toContain('Outer failure')
    expect(html).not.toContain('private selection details')
    expect(html).not.toContain('Selected content')
  },
)

test.each(['complete', 'abort'] as const)(
  'releases a hidden child selector when the document ends via %s',
  async (finish) => {
    const parentTitle = deferred<string>()
    const childValue = deferred<string>()
    const childSelect = vi.fn(() => ({ value: childValue.promise }))
    const childView = vi.fn(() => null)
    const store = prepareStore({ reducer: { visits: visits.reducer } })({ pathname: '/', pattern: '/' })
    const subscribe = store.subscribe
    const unsubscribe = vi.fn()
    const registrations = vi.spyOn(store, 'subscribe').mockImplementation((listener) => {
      const detach = subscribe(listener)
      return () => {
        detach()
        unsubscribe(listener)
      }
    })
    const handle = createDocumentHandler(
      defineRoutes([layout('parent', [index('child')])]),
      {
        parent: {
          loader: () => ({ title: parentTitle.promise }),
          Pending: () => createElement('p', null, 'Waiting for parent'),
          Error: () => null,
          default: ({ data }) => createElement('h1', null, data.title),
        },
        child: { select: childSelect, Error: () => null, default: childView },
      },
      () => store,
    )

    const controller = new AbortController()
    const read = readDocument(await handle(new Request('https://example.com/', { signal: controller.signal })))
    await read('Waiting for parent')
    expect(registrations).toHaveBeenCalled()
    expect(childSelect).toHaveBeenCalled()
    if (finish === 'complete') {
      parentTitle.resolve('Done')
      expect(await read()).toContain('<h1>Done</h1>')
    } else {
      const ended = read().catch(() => {})
      controller.abort()
      await ended
      parentTitle.reject(new Error('Parent settled after cancellation'))
    }
    expect(childView).not.toHaveBeenCalled()
    const evaluations = childSelect.mock.calls.length
    store.dispatch(visits.actions.increment())
    childValue.reject(new Error('Child settled after document ended'))
    await setImmediate()
    expect(childSelect).toHaveBeenCalledTimes(evaluations)
    expect(unsubscribe).toHaveBeenCalledTimes(registrations.mock.calls.length)
  },
)

test('a delayed first render gets the same Redux snapshot through selected data and useSelector', async () => {
  const parent = deferred<string>()
  const store = prepareStore({ reducer: { visits: visits.reducer } })({ pathname: '/', pattern: '/' })
  type State = ReturnType<typeof store.getState>

  const handle = createDocumentHandler(
    defineRoutes([layout('shell', [index('page')])]),
    {
      shell: {
        async loader({ store }) {
          const title = await parent.promise
          store.dispatch(visits.actions.increment())
          return { title }
        },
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
  const store = prepareStore({ reducer: { visits: visits.reducer } })({ pathname: '/', pattern: '/' })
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
  const store = prepareStore({ reducer: { visits: visits.reducer } })({ pathname: '/', pattern: '/' })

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
        Error: () => null,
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

test('a newly rejected child selection reaches its inherited Error before the owner reveals', async () => {
  const parent = deferred<string>()
  const failure = deferred<string>()
  const store = prepareStore({ reducer: { visits: visits.reducer } })({ pathname: '/', pattern: '/' })

  const handle = createDocumentHandler(
    defineRoutes([layout('shell', [index('page')])]),
    {
      shell: {
        loader: () => ({ title: parent.promise }),
        Pending: () => createElement('p', null, 'Preparing shell'),
        Error: () => createElement('p', null, 'Shell unavailable'),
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
  failure.reject(new Error('private title failure'))
  await setImmediate()
  store.dispatch(visits.actions.increment())
  const later = await read()
  parent.resolve('Ready')

  expect(later).toContain('<p>Shell unavailable</p>')
  expect(later).not.toContain('Shell ready')
  expect(later).not.toContain('Original')
  expect(later).not.toContain('private title failure')
})

test('a child first reached behind native Suspense uses its inherited Error inside the streamed layout', async () => {
  const reveal = deferred<string>()
  const store = prepareStore({ reducer: { visits: visits.reducer } })({ pathname: '/', pattern: '/' })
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
        Error: () => createElement('p', null, 'Section unavailable'),
      },
      page: {
        select(state: ReturnType<typeof store.getState>) {
          if (state.visits) throw new Error('private failure at presentation')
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
