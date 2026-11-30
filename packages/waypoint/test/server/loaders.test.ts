import { setImmediate } from 'node:timers/promises'
import { createElement } from 'react'
import { expect, test, vi } from 'vitest'

import { defineRoutes, index, layout, route } from '../../src/index'
import { createDocumentHandler } from '../../src/server/document'

test('starts every matched loader before waiting and gives each module its own result', async () => {
  const request = new Request('https://example.com/projects/a%2Fb?tab=summary')
  const deferred = { title: new Promise<string>(() => {}) }
  const layoutData = { title: 'Projects', deferred }
  const projectData = { title: 'Project details' }
  const indexData = { title: 'Overview' }
  const calls: string[] = []

  let releaseLayout!: () => void
  const layoutGate = new Promise<void>((resolve) => {
    releaseLayout = resolve
  })

  const handle = createDocumentHandler(
    defineRoutes([
      layout('shell', [
        route('projects/:id', 'project', [layout('pane', [index('overview')])]),
        route('other', 'other'),
      ]),
    ]),
    {
      shell: {
        async loader({ params, request: incoming }) {
          expect(incoming).toBe(request)
          expect(params).toEqual({ id: 'a/b' })
          calls.push('shell')
          await layoutGate
          return layoutData
        },
        default({ data, loaderData, children }) {
          expect(loaderData).toBe(layoutData)
          expect(data.deferred).toBe(deferred)
          return createElement('main', { title: String(data.title) }, children)
        },
      },
      project: {
        loader({ params, request: incoming }) {
          expect(incoming).toBe(request)
          expect(params).toEqual({ id: 'a/b' })
          calls.push('project')
          return projectData
        },
        default({ data, loaderData, children }) {
          expect(loaderData).toBe(projectData)
          return createElement('section', { title: String(data.title) }, children)
        },
      },
      pane: {
        default({ data, loaderData, children }) {
          expect(data).toStrictEqual({})
          expect(loaderData).toStrictEqual({})
          return children
        },
      },
      overview: {
        loader() {
          calls.push('overview')
          return indexData
        },
        default({ data, loaderData }) {
          expect(loaderData).toBe(indexData)
          return createElement('h1', null, String(data.title))
        },
      },
      other: {
        loader: () => {
          throw new Error('Unmatched loader ran')
        },
        default: () => null,
      },
    },
  )

  const pending = handle(request)
  await setImmediate()
  try {
    expect(calls.sort()).toEqual(['overview', 'project', 'shell'])
  } finally {
    releaseLayout()
  }
  const response = await pending
  expect(await response.text()).toContain('<main title="Projects"><section title="Project details"><h1>Overview</h1>')
})

test.each([
  { path: '/', expected: [undefined, undefined, undefined] },
  { path: '/one/two/three', expected: ['one', 'two', 'three'] },
])('exposes only captured prototype names to the loader and component for $path', async ({ path, expected }) => {
  const names = ['constructor', 'toString', '__proto__']
  const seen = vi.fn()
  const routes = defineRoutes([index('page'), route(':constructor/:toString/:__proto__', 'page')])
  const handle = createDocumentHandler(routes, {
    page: {
      loader({ params }) {
        seen(
          'loader',
          names.map((name) => params[name]),
        )
        return {}
      },
      default({ params }) {
        seen(
          'component',
          names.map((name) => params[name]),
        )
        return null
      },
    },
  })

  await handle(new Request(new URL(path, 'https://example.com')))
  expect(seen.mock.calls).toEqual([
    ['loader', expected],
    ['component', expected],
  ])
})

test('loads a reused module once per request and renders both matched nodes', async () => {
  const loader = vi.fn(() => ({ label: 'shared' }))
  const handle = createDocumentHandler(defineRoutes([layout('shared', [index('shared')])]), {
    shared: {
      loader,
      default: ({ data, children }) => createElement('section', { title: String(data.label) }, children),
    },
  })

  const request = new Request('https://example.com/')
  const response = await handle(request)
  expect(await response.text()).toContain('<section title="shared"><section title="shared"></section></section>')
  expect(loader).toHaveBeenCalledTimes(1)

  await handle(request)
  expect(loader).toHaveBeenCalledTimes(2)
})

test('keeps pending loader fields local to overlapping requests', async () => {
  let releaseFirst!: () => void
  const gate = new Promise<void>((resolve) => {
    releaseFirst = resolve
  })

  const handle = createDocumentHandler(defineRoutes([route(':id', 'project')]), {
    project: {
      loader({ params }) {
        return { title: params.id === 'first' ? gate.then(() => params.id) : Promise.resolve(params.id) }
      },
      default: ({ data }) => createElement('h1', null, String(data.title)),
    },
  })

  const first = handle(new Request('https://example.com/first'))
  try {
    const second = await handle(new Request('https://example.com/second'))
    expect(await second.text()).toContain('<h1>second</h1>')
  } finally {
    releaseFirst()
  }
  expect(await (await first).text()).toContain('<h1>first</h1>')
})

test('accepts a null-prototype record and preserves its identity in loaderData', async () => {
  const record = Object.assign(Object.create(null), { title: 'Home', ['__proto__']: Promise.resolve('field') })
  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: {
      loader: () => record,
      default: ({ data, loaderData }) => {
        expect(loaderData).toBe(record)
        expect(Object.hasOwn(data, '__proto__')).toBe(true)
        expect(data['__proto__']).toBe('field')
        return createElement('h1', null, String(data.title))
      },
    },
  })
  const response = await handle(new Request('https://example.com/'))
  expect(await response.text()).toContain('<h1>Home</h1>')
})

class ProjectSummary {
  title = 'Projects'
}

test.each([
  ['null', null],
  ['undefined', undefined],
  ['a scalar', 'scalar'],
  ['an array', ['field']],
  ['a function', () => 'field'],
  ['a Response', new Response()],
  ['a class instance', new ProjectSummary()],
] as const)('rejects %s returned by a loader', async (_description, result) => {
  const render = vi.fn(() => null)
  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: { loader: () => result, default: render },
  })
  const report = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    const response = await handle(new Request('https://example.com/'))
    expect(response.status).toBe(500)
    expect(report).toHaveBeenCalledWith(
      expect.stringContaining('home'),
      expect.objectContaining({ message: expect.stringMatching(/plain record/i) }),
    )
  } finally {
    report.mockRestore()
  }
  expect(render).not.toHaveBeenCalled()
})

test('resolves top-level fields concurrently and waits for unread fields before rendering', async () => {
  let release!: () => void
  const unread = new Promise<void>((resolve) => {
    release = resolve
  })
  const then = vi.fn((resolve: (title: string) => void) => resolve('Home'))
  const readThen = vi.fn(() => then)
  const title = {
    get then() {
      return readThen()
    },
  }
  const readTitle = vi.fn(() => title)
  const nested = { pending: new Promise<string>(() => {}) }
  const list = [nested.pending]
  const promisedList = Promise.resolve(list)
  const raw = Object.freeze({
    unread,
    get title() {
      return readTitle()
    },
    nested,
    list,
    promisedList,
  })

  const rendered = vi.fn()
  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: {
      loader: async () => raw,
      default({ data, loaderData }) {
        rendered()
        expect(loaderData).toBe(raw)
        expect(loaderData.unread).toBe(unread)
        expect(loaderData.promisedList).toBe(promisedList)
        expect(data.nested).toBe(nested)
        expect(data.list).toBe(list)
        expect(data.promisedList).toBe(list)
        return createElement('h1', null, data.title)
      },
    },
  })

  const pending = handle(new Request('https://example.com/'))
  try {
    await setImmediate()
    expect(then).toHaveBeenCalledOnce()
    expect(readThen).toHaveBeenCalledOnce()
    expect(readTitle).toHaveBeenCalledOnce()
    expect(rendered).not.toHaveBeenCalled()
  } finally {
    release()
  }
  const response = await pending
  expect(await response.text()).toContain('<h1>Home</h1>')
})

test('propagates the first rejected field and observes later sibling rejections', async () => {
  const failure = new Error('Title failed')
  const render = vi.fn(() => null)
  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: {
      loader: () => ({
        title: Promise.reject(failure),
        details: setImmediate().then(() => {
          throw new Error('Details failed')
        }),
      }),
      default: render,
    },
  })

  const response = await handle(new Request('https://example.com/'))
  expect(response.status).toBe(500)
  expect(await response.text()).not.toContain(failure.message)
  await setImmediate()
  expect(render).not.toHaveBeenCalled()
})

test('observes later fields even if an earlier getter throws', async () => {
  const failure = new Error('Field access failed')
  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: {
      loader: () => ({
        get title(): string {
          throw failure
        },
        details: Promise.reject(new Error('Details failed')),
      }),
      default: () => null,
    },
  })

  const response = await handle(new Request('https://example.com/'))
  expect(response.status).toBe(500)
  expect(await response.text()).not.toContain(failure.message)
  await setImmediate()
})

test('propagates a rejected outer loader promise', async () => {
  const failure = new Error('The index could not load')
  const handle = createDocumentHandler(defineRoutes([index('home')]), {
    home: { loader: () => Promise.reject(failure), default: () => null },
  })
  const response = await handle(new Request('https://example.com/'))
  expect(response.status).toBe(500)
  expect(await response.text()).not.toContain(failure.message)
})

test('observes a later field rejection after a sibling loader throws', async () => {
  const failure = new Error('The layout could not load')
  const indexLoader = vi.fn(async () => {
    await setImmediate()
    return { title: Promise.reject(new Error('The index title could not load')) }
  })
  const render = vi.fn(() => null)
  const handle = createDocumentHandler(defineRoutes([layout('shell', [index('home')])]), {
    shell: {
      loader: () => {
        throw failure
      },
      default: render,
    },
    home: { loader: indexLoader, default: render },
  })

  const response = await handle(new Request('https://example.com/'))
  expect(response.status).toBe(500)
  expect(await response.text()).not.toContain(failure.message)
  await setImmediate()
  expect(indexLoader).toHaveBeenCalledOnce()
  expect(render).not.toHaveBeenCalled()
})

test.each([
  ['HEAD', '/', 200],
  ['HEAD', '/missing', 404],
  ['GET', '/missing', 404],
  ['POST', '/', 405],
] as const)('skips loaders and route components for %s %s', async (method, path, status) => {
  const loader = vi.fn(() => ({ title: 'Home' }))
  const render = vi.fn(() => null)
  const handle = createDocumentHandler(defineRoutes([index('home')]), { home: { loader, default: render } })

  const response = await handle(new Request(new URL(path, 'https://example.com'), { method }))

  expect(response.status).toBe(status)
  expect(loader).not.toHaveBeenCalled()
  expect(render).not.toHaveBeenCalled()
})
