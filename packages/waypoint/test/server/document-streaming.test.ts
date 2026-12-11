import { once } from 'node:events'
import { setImmediate } from 'node:timers/promises'
import { createElement, Suspense, use } from 'react'
import { expect, test, vi } from 'vitest'

import { expectConsoleError } from '../../../../test/expected-console-error'
import { defineRoutes, index, layout, route } from '../../src/index'
import { createDocumentHandler } from '../fixtures/document'
import { visits } from '../fixtures/visits'
import { createVisitsStore } from '../fixtures/visits-store'
import { deferred, readDocument } from '../helpers/async'

test('streams ready parent HTML and local Pending before rendering a resolved child', async () => {
  const field = deferred<string>()
  const raw = { label: field.promise }
  const loader = vi.fn(() => raw)

  const handle = createDocumentHandler(defineRoutes([layout('shell', [route(':id', 'page', [index('page')])])]), {
    shell: { default: ({ children }) => createElement('main', null, createElement('h1', null, 'Projects'), children) },
    page: {
      loader,
      Pending: ({ params }) => createElement('p', null, `Loading ${params.id}`),
      ErrorBoundary: () => createElement('p', null, 'Unavailable'),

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
      ErrorBoundary: () => null,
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

test.each(['response body', 'incoming request'] as const)(
  'canceling the %s aborts outstanding loader work',
  async (source) => {
    const release = new EventTarget()
    const started = deferred<{ signal: AbortSignal; work: Promise<unknown[]> }>()
    const handle = createDocumentHandler(defineRoutes([index('page')]), {
      page: {
        loader({ request }) {
          const work = once(release, 'ready', { signal: request.signal })
          started.resolve({ signal: request.signal, work })

          return { work }
        },

        Pending: () => createElement('p', null, 'Waiting'),
        default: () => null,
      },
    })

    const caller = new AbortController()
    const request = new Request('https://example.com/', { signal: caller.signal })

    try {
      const response = await handle(request)
      const { signal, work } = await started.promise
      expect(signal.aborted).toBe(false)

      const reason = new Error('Document abandoned')
      if (source === 'response body') {
        await response.body!.cancel(reason)

        expect(request.signal.aborted).toBe(false)
      } else {
        caller.abort(reason)
      }

      expect(signal.aborted).toBe(true)
      await expect(work).rejects.toMatchObject({ name: 'AbortError', cause: reason })
    } finally {
      release.dispatchEvent(new Event('ready'))
    }
  },
)

test('a render exception in the document shell produces a safe root failure', async () => {
  const failure = new Error('private render failure')
  expectConsoleError(failure)

  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: {
      default() {
        throw failure
      },

      ErrorBoundary: () => createElement('p', null, 'Loader failed'),
    },
  })
  const response = await handle(new Request('https://example.com/'))
  expect(response.status).toBe(500)

  const html = await response.text()
  expect(html).toContain('<h1>Internal Server Error</h1>')
  expect(html).not.toContain('private render failure')
  expect(html).not.toContain('Loader failed')
})

test('an unexpected render exception after the shell terminates delivery safely', async () => {
  const failure = new Error('private component exception')
  expectConsoleError(failure)

  const field = deferred<string>()
  const handle = createDocumentHandler(defineRoutes([index('page')]), {
    page: {
      loader: () => ({ title: field.promise }),
      Pending: () => createElement('p', null, 'Waiting'),
      ErrorBoundary: () => createElement('p', null, 'Loader failed'),
      default() {
        throw failure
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

test.each(['complete', 'abort'] as const)(
  'releases a hidden child selector when the document ends via %s',
  async (finish) => {
    const parentTitle = deferred<string>()
    const childValue = deferred<string>()
    const childSelect = vi.fn(() => ({ value: childValue.promise }))
    const childView = vi.fn(() => null)

    const store = createVisitsStore()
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
          ErrorBoundary: () => null,
          default: ({ data }) => createElement('h1', null, data.title),
        },

        child: { select: childSelect, ErrorBoundary: () => null, default: childView },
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
