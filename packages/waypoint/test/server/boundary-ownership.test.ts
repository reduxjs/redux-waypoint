import { setImmediate } from 'node:timers/promises'
import { createElement } from 'react'
import { expect, test, vi } from 'vitest'

import { expectConsoleError } from '../../../../test/expected-console-error'
import { defineRoutes, index, layout, route } from '../../src/index'
import { createDocumentHandler } from '../fixtures/document'
import { deferred, readDocument } from '../helpers/async'

test('a synchronously available module renders without its pending presentation', async () => {
  const pending = vi.fn(() => createElement('p', null, 'Pending page'))
  const handle = createDocumentHandler(defineRoutes([index('page')]), {
    page: {
      loader: () => ({ title: 'Ready' }),
      Pending: pending,
      ErrorBoundary: () => null,
      default: ({ data }) => createElement('h1', null, data.title),
    },
  })

  const response = await handle(new Request('https://example.com/'))
  const html = await response.text()

  expect(html).toContain('<h1>Ready</h1>')
  expect(html).not.toContain('Pending page')
})

test('a child with its own ErrorBoundary can still suspend to a parent Pending', async () => {
  const title = deferred<string>()

  const handle = createDocumentHandler(defineRoutes([layout('shell', [index('home')])]), {
    shell: {
      default: ({ children }) => createElement('main', null, children),
      Pending: () => createElement('p', null, 'Preparing home'),
    },

    home: {
      loader: () => ({ title: title.promise }),
      ErrorBoundary: () => createElement('p', null, 'Home unavailable'),
      default: ({ data }) => createElement('h1', null, data.title),
    },
  })

  const read = readDocument(await handle(new Request('https://example.com/')))
  await read('<p>Preparing home</p>')

  title.resolve('Home')

  expect(await read()).toContain('<h1>Home</h1>')
})

test('streams a safe local error after a late field failure', async () => {
  const failure = new Error('private database failure')
  expectConsoleError('Module "child" failed.', failure)

  const work = deferred<string>()
  const page = vi.fn(() => createElement('h1', null, 'Default page'))

  const handle = createDocumentHandler(defineRoutes([layout('shell', [route(':id', 'child')])]), {
    shell: { default: ({ children }) => createElement('main', null, createElement('h1', null, 'Shell'), children) },
    child: {
      loader: () => ({ label: work.promise }),
      Pending: () => createElement('p', null, 'Loading child'),

      ErrorBoundary: ({ error, params }) => {
        expect(Object.keys(error)).toEqual(['message'])

        return createElement('p', null, `Unavailable ${params.id}: ${error.message}`)
      },

      default: page,
    },
  })

  const response = await handle(new Request('https://example.com/messages'))
  expect(response.status).toBe(200)
  const read = readDocument(response)
  expect(await read('Loading child')).toContain('<h1>Shell</h1>')

  work.reject(failure)
  const later = await read()

  expect(later).toContain('Unavailable messages:')
  expect(later).not.toContain('private database failure')
  expect(page).not.toHaveBeenCalled()
})

test('a late top-level loader failure shows a safe local error in the first HTML, never the Pending view', async () => {
  const failure = new Error('private database failure')
  expectConsoleError('Module "child" failed.', failure)

  const work = deferred<string>()
  const pending = vi.fn(() => createElement('p', null, 'Loading child'))
  const page = vi.fn(() => createElement('h1', null, 'Default page'))

  const handle = createDocumentHandler(defineRoutes([layout('shell', [route(':id', 'child')])]), {
    shell: { default: ({ children }) => createElement('main', null, createElement('h1', null, 'Shell'), children) },
    child: {
      loader: () => work.promise.then((label) => ({ label })),
      Pending: pending,

      ErrorBoundary: ({ error, params }) => {
        expect(Object.keys(error)).toEqual(['message'])

        return createElement('p', null, `Unavailable ${params.id}: ${error.message}`)
      },

      default: page,
    },
  })

  const answer = handle(new Request('https://example.com/messages'))
  await setImmediate()

  work.reject(failure)

  const response = await answer
  const html = await response.text()

  expect(response.status).toBe(500)
  expect(html).toContain('<h1>Shell</h1>')
  expect(html).toContain('Unavailable messages:')
  expect(html).not.toContain('private database failure')
  expect(pending).not.toHaveBeenCalled()
  expect(page).not.toHaveBeenCalled()
})

test('a child without presentations uses the nearest enclosing Pending and ErrorBoundary', async () => {
  const failure = new Error('private service failure')
  expectConsoleError('Module "page" failed.', failure)

  const field = deferred<string>()

  const handle = createDocumentHandler(defineRoutes([layout('outer', [layout('inner', [index('page')])])]), {
    outer: {
      default: ({ children }) => createElement('main', null, createElement('h1', null, 'Outer shell'), children),
      Pending: () => createElement('p', null, 'Outer pending'),
      ErrorBoundary: () => createElement('p', null, 'Outer error'),
    },

    inner: {
      default: ({ children }) => createElement('section', null, createElement('h2', null, 'Inner layout'), children),
      Pending: () => createElement('p', null, 'Inner pending'),
      ErrorBoundary: () => createElement('p', null, 'Inner error'),
    },

    page: { loader: () => ({ title: field.promise }), default: ({ data }) => createElement('p', null, data.title) },
  })

  const read = readDocument(await handle(new Request('https://example.com/')))
  const shell = await read('Inner pending')

  expect(shell).toContain('Outer shell')
  expect(shell).not.toContain('Inner layout')
  expect(shell).not.toContain('Outer pending')

  field.reject(failure)
  const later = await read()

  expect(later).toContain('<p>Inner error</p>')
  expect(later).not.toContain('Outer error')
})

test('an unowned loader failure produces a safe root document with status 500', async () => {
  const failure = new Error('secret token from upstream')
  expectConsoleError('Module "home" failed.', failure)

  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: {
      loader: () => {
        throw failure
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

test('a Pending-only module retains the streamed shell and receives a safe fallback on late failure', async () => {
  const failure = new Error('private failure after shell')
  expectConsoleError('Module "page" failed.', failure)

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

  field.reject(failure)
  const tail = await read()

  expect(tail).toContain('<h1>Internal Server Error</h1>')
  expect(tail).not.toContain('private failure after shell')
})

test('observes a child field rejection even when its parent error presentation omits the child', async () => {
  const failure = new Error('parent failed')
  expectConsoleError('Module "shell" failed.', failure)

  const child = deferred<string>()
  const renderChild = vi.fn(() => null)
  const handle = createDocumentHandler(defineRoutes([layout('shell', [index('page')])]), {
    shell: {
      loader: () => Promise.reject(failure),
      default: ({ children }) => children,
      ErrorBoundary: () => createElement('p', null, 'Layout unavailable'),
    },

    page: { loader: () => ({ content: child.promise }), default: renderChild },
  })

  const html = await (await handle(new Request('https://example.com/'))).text()

  expect(html).toContain('Layout unavailable')
  expect(renderChild).not.toHaveBeenCalled()

  child.reject(new Error('child failed later'))
  await setImmediate()
})

test('a late unowned failure wakes an enclosing module still waiting for its own loader', async () => {
  const failure = new Error('Private child error')
  expectConsoleError('Module "child" failed.', failure)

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
  child.reject(failure)

  try {
    expect(await read()).toContain('<h1>Internal Server Error</h1>')
  } finally {
    parent.resolve('late')
  }
})

test.each(['throw', 'read', 'return'] as const)(
  'handles a selector %s failure with the nearest safe ErrorBoundary presentation',
  async (mode) => {
    const reason = new Error('private selection details')
    expectConsoleError('Module "home" failed.', reason)

    const handle = createDocumentHandler(defineRoutes([layout('outer', [index('home')])]), {
      outer: {
        ErrorBoundary: () => createElement('p', null, 'Outer failure'),
        default: ({ children }) => createElement('main', null, children),
      },

      home: {
        loader: () => ({ title: Promise.reject(reason) }),
        select(_state, { read, loaderData }) {
          if (mode === 'throw') throw reason
          return { label: mode === 'read' ? read(loaderData.title) : loaderData.title }
        },

        ErrorBoundary: ({ error }) => createElement('p', null, `Local failure: ${error.message}`),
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
