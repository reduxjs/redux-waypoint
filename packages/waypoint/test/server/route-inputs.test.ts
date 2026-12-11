import type { StandardSchemaV1 } from '@standard-schema/spec'
import type { ReactNode } from 'react'

import type { RenderDocument } from '../../src/server/request'

import { createElement } from 'react'
import * as v from 'valibot'
import { expect, test, vi } from 'vitest'
import { z } from 'zod'

import { expectConsoleError } from '../../../../test/expected-console-error'
import { defineRoutes, index, layout, route } from '../../src'
import { createRequestHandler } from '../../src/server/request'
import { createDefaultStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import { deferred } from '../helpers/async'

const request = (path: string, init?: RequestInit) => new Request(new URL(path, 'https://example.test'), init)

test.each([{}, { params: undefined, search: undefined }])(
  'schema-free modules receive raw URL inputs (%j)',
  async (schemas) => {
    const handle = createDocumentHandler(defineRoutes([route(':id', 'page')]), {
      page: {
        ...schemas,
        loader({ params, search }) {
          expect(params.id).toBe('a/b')
          expect(Object.getPrototypeOf(search)).toBeNull()
          expect(search.constructor).toBeUndefined()
          expect(search.missing).toBeUndefined()
          expect(search).toEqual({ tag: ['a b', 'c+d'], bare: '', '': 'empty key', café: '%2F', ['__proto__']: 'mine' })
          return {}
        },
        default: () => 'ready',
      },
    })
    const response = await handle(request('/a%2Fb?tag=a+b&&tag=c%2Bd&bare&=empty+key&caf%C3%A9=%252F&__proto__=mine'))
    expect(await response.text()).toContain('ready')
  },
)

test('all matched schemas finish before any loader starts; each module consumes its own outputs', async () => {
  const validating = deferred<void>()
  const release = deferred<void>()
  const parentLoad = vi.fn()
  const childLoad = vi.fn()
  const parent = {
    params: z.object({
      id: z.string().transform(async (id) => {
        // The child validator must start even while the parent's validation is pending.
        await validating.promise
        return Number(id)
      }),
    }),
    search: z.object({ page: z.coerce.number().default(1) }),
  }
  const child = {
    params: v.pipeAsync(
      v.object({ id: v.string() }),
      v.transformAsync(async ({ id }) => {
        validating.resolve()
        await release.promise
        return id.toUpperCase()
      }),
    ),
    search: v.object({ tag: v.array(v.string()) }),
  }

  const handle = createDocumentHandler(defineRoutes([route('item/:id', 'parent', [index('child')])]), {
    parent: {
      ...parent,
      loader(inputs) {
        parentLoad(inputs.params, inputs.search)
        return {}
      },
      default({ params, search, children }) {
        return createElement('main', { title: params.id.toFixed(search.page) }, children)
      },
    },
    child: {
      ...child,
      loader(inputs) {
        childLoad(inputs.params, inputs.search)
        return {}
      },
      select(_state, { params, search }) {
        return { label: params + ':' + search.tag.join('/') }
      },
      default({ data }) {
        return createElement('p', null, String(data.label))
      },
    },
  })

  const pending = handle(request('/item/05?tag=A&tag=B'))
  await validating.promise
  expect(parentLoad).not.toHaveBeenCalled()
  expect(childLoad).not.toHaveBeenCalled()
  release.resolve()

  const response = await pending
  expect(await response.text()).toContain('<main title="5.0"><p>05:A/B</p></main>')
  expect(parentLoad).toHaveBeenCalledExactlyOnceWith({ id: 5 }, { page: 1 })
  expect(childLoad).toHaveBeenCalledExactlyOnceWith('05', { tag: ['A', 'B'] })
})

test('a validator that edits its input cannot rewrite another module’s raw query', async () => {
  const mutating = z.preprocess(
    (raw) => {
      if (raw && typeof raw === 'object' && 'tag' in raw && Array.isArray(raw.tag)) raw.tag.reverse()
      return raw
    },
    z.object({ tag: z.array(z.string()) }),
  )

  const handle = createDocumentHandler(defineRoutes([layout('shell', [index('page')])]), {
    shell: {
      search: mutating,
      default: ({ search, children }) => createElement('main', { title: search.tag.join('/') }, children),
    },
    page: {
      default({ search }) {
        return createElement('p', null, Array.isArray(search.tag) && search.tag.join('/'))
      },
    },
  })

  const response = await handle(request('/?tag=first&t%61g=second'))
  expect(await response.text()).toContain('<main title="second/first"><p>first/second</p></main>')
})

test('a reused module validates once and inherited failures render with the owning module’s inputs', async () => {
  const failure = new Error('private')
  expectConsoleError('Module "bad" failed.', failure)

  const parse = vi.fn((value: string) => Number(value))
  const group = {
    params: z.object({ id: z.string().transform(parse) }),
    search: z.object({ limit: z.coerce.number().default(3) }),
  }
  const handle = createDocumentHandler(defineRoutes([layout('outer', [route(':id', 'outer', [index('bad')])])]), {
    outer: {
      ...group,
      ErrorBoundary({ params, search }) {
        return createElement('p', null, params.id.toFixed(search.limit))
      },
      default: ({ children }) => children,
    },
    bad: {
      params: v.pipe(
        v.object({ id: v.string() }),
        v.transform((x) => x.id),
      ),
      loader() {
        throw failure
      },
      default: () => null,
    },
  })
  const response = await handle(request('/12'))
  expect(await response.text()).toContain('<p>12.000</p>')
  expect(parse).toHaveBeenCalledOnce()
})

test('an inherited ErrorBoundary uses the location of the route occurrence that declared it', async () => {
  let bases: unknown
  const render: RenderDocument = async (document, lifetime) => {
    lifetime.finishSelections()
    bases = document.routes.map((route) => route.errorRegion.boundary?.location.bases)
    return new Response(null)
  }

  // The same file declares the ErrorBoundary at two levels, so each occurrence owns the routes below it.
  const routes = defineRoutes([route('a/:x', 'group', [route('b/:y', 'group', [route('c', 'page')])])])
  const modules = {
    group: { ErrorBoundary: () => null, default: ({ children }: { children: ReactNode }) => children },
    page: { default: () => null },
  }
  await createRequestHandler({ routes, modules, createStore: createDefaultStore, render })(request('/a/1/b/2/c'))

  expect(bases).toEqual([['/a/1'], ['/a/1', '/a/1/b/2'], ['/a/1', '/a/1/b/2']])
})

test.each(['/', '/?size=private-value', '/?size=1&size=2', '/?size=%', '/?bad%FF=value', '/?size=%C3%28'])(
  'invalid inputs produce a safe 400 before store creation or loader execution for %s',
  async (path) => {
    const store = vi.fn(createDefaultStore)
    const loader = vi.fn(() => ({}))
    const render = vi.fn(async () => new Response('Rendered'))
    const modules = {
      shell: { default: () => null, loader },
      page: { default: () => null, search: z.object({ size: z.string().regex(/^\d+$/, 'private schema message') }) },
    }
    const handle = createRequestHandler({
      routes: defineRoutes([layout('shell', [index('page')])]),
      modules,
      createStore: store,
      render,
    })

    for (const init of [{}, { headers: { Accept: 'text/x-component' } }, { method: 'HEAD' }]) {
      const response = await handle(request(path, init))
      expect(response.status).toBe(400)
      const text = await response.text()
      if (init.method === 'HEAD') expect(text).toBe('')
      else expect(text).toContain('<h1>Bad Request</h1>')
      expect(text).not.toMatch(/private|ZodError/)
    }
    expect(store).not.toHaveBeenCalled()
    expect(loader).not.toHaveBeenCalled()
    expect(render).not.toHaveBeenCalled()
  },
)

test('validator exceptions are safe internal errors and a disconnected request stops waiting for validation', async () => {
  const failure = new Error('private validator exception')
  expectConsoleError(failure)

  const gate = deferred<StandardSchemaV1.Result<unknown>>()
  const schema: StandardSchemaV1 = { '~standard': { version: 1, vendor: 'test', validate: () => gate.promise } }
  const store = vi.fn(createDefaultStore)
  const render = vi.fn(async () => new Response('Rendered'))
  const handle = createRequestHandler({
    routes: defineRoutes([index('page')]),
    modules: { page: { default: () => null, search: schema } },
    createStore: store,
    render,
  })

  const abort = new AbortController()
  const abandoned = handle(request('/', { signal: abort.signal }))
  abort.abort(new Error('Disconnected'))
  await expect(abandoned).rejects.toBe(abort.signal.reason)
  const live = handle(request('/'))
  gate.reject(failure)
  const failed = await live
  expect(failed.status).toBe(500)
  expect(await failed.text()).not.toContain('private')
  expect(store).not.toHaveBeenCalled()
  expect(render).not.toHaveBeenCalled()
})

test('callable params and search schemas parse inputs through their Standard Schema validators', async () => {
  const params = Object.assign(() => {}, { '~standard': z.object({ id: z.coerce.number() })['~standard'] })
  const search = Object.assign(() => {}, { '~standard': z.object({ page: z.coerce.number() })['~standard'] })
  const handle = createDocumentHandler(defineRoutes([route(':id', 'project')]), {
    project: { params, search, default: ({ params, search }) => createElement('p', null, params.id + search.page) },
  })

  const page = await handle(request('/42?page=2'))
  expect(await page.text()).toContain('<p>44</p>')
})
