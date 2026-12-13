import type { ReactNode } from 'react'

import type { UrlInputs } from '../../src/modules/module-types'
import type { RenderDocument } from '../../src/server/request'

import { createElement } from 'react'
import { expect, onTestFinished, test, vi } from 'vitest'

import { expectConsoleError } from '../../../../test/expected-console-error'
import { defineRoutes, index, layout, route } from '../../src'
import { createRequestHandler } from '../../src/server/request'
import { createDefaultStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import { deferred, readDocument } from '../helpers/async'

const request = (path: string, init?: RequestInit) => new Request(new URL(path, 'https://example.test'), init)

test('decoded URL values reach route middleware, loaders, selectors and views without running named exports', async () => {
  const warn = captureWarnings('development')
  const validate = vi.fn(() => ({ issues: [{ message: 'not a route validator' }] }))
  const schema = { '~standard': { version: 1, vendor: 'test', validate } }
  const seen: string[] = []

  function check(phase: string, { params, search }: UrlInputs) {
    seen.push(phase)
    expect(params).toEqual({ id: '0007', path: 'a/b' })
    expect(Object.getPrototypeOf(params)).toBeNull()
    expect(Object.getPrototypeOf(search)).toBeNull()
    expect(search.missing).toBeUndefined()
    expect(search.constructor).toBeUndefined()
    expect(search).toEqual({
      tag: ['a b', '', 'c+d'],
      bare: '',
      empty: '',
      '': 'empty key',
      café: '%2F',
      ['__proto__']: 'mine',
    })
  }

  const namedExports = { params: schema, search: schema }
  const handle = createDocumentHandler(defineRoutes([layout('shell', [route(':id/:path', 'page')])]), {
    shell: {
      ...namedExports,
      middleware: [
        (args) => {
          check('middleware', args)
        },
      ],
      loader(args) {
        check('shell', args)
        return {}
      },
      default: ({ children }) => children,
    },
    page: {
      ...namedExports,
      loader(args) {
        check('loader', args)
        return { id: args.params.id }
      },
      select(_, args) {
        check('selector', args)
        return { label: 'Item ' + args.loaderData.id }
      },
      default(props) {
        check('view', props)
        return createElement('p', null, String(props.data.label))
      },
    },
  })

  const page = await handle(
    request('/0007/a%2Fb?tag=a+b&&tag=&tag=c%2Bd&bare&empty=&=empty+key&caf%C3%A9=%252F&__proto__=mine'),
  )
  expect(page.status).toBe(200)
  expect(await page.text()).toContain('<p>Item 0007</p>')
  expect(seen).toEqual(['middleware', 'shell', 'loader', 'selector', 'view'])
  expect(validate).not.toHaveBeenCalled()
  expect(warn).not.toHaveBeenCalled()
})

test('a loader can apply its own defaults and reject a well-formed query without a framework warning', async () => {
  const warn = captureWarnings('development')
  const handle = createDocumentHandler(defineRoutes([index('items')]), {
    items: {
      loader({ search }) {
        const size = search.size ?? '10'
        if (typeof size !== 'string' || !/^\d+$/.test(size)) return new Response('Invalid size', { status: 400 })

        return { size: Number(size) }
      },
      default: ({ data }) => createElement('p', null, String(data.size)),
    },
  })

  const defaultSize = await handle(request('/'))
  const customSize = await handle(request('/?size=003'))
  const invalid = await handle(request('/?size=3&size=4'))

  expect(await defaultSize.text()).toContain('<p>10</p>')
  expect(await customSize.text()).toContain('<p>3</p>')
  expect(invalid.status).toBe(400)
  expect(await invalid.text()).toBe('Invalid size')
  expect(warn).not.toHaveBeenCalled()
})

test('an inherited Pending and ErrorBoundary receive raw inputs while a deferred field settles', async () => {
  const failure = new Error('private failure')
  expectConsoleError('Module "page" failed.', failure)
  const field = deferred<string>()
  const handle = createDocumentHandler(defineRoutes([layout('shell', [route(':id', 'page')])]), {
    shell: {
      Pending: ({ params, search }) => createElement('p', null, `Loading ${params.id} ${search.tab}`),
      ErrorBoundary: ({ params, search }) => createElement('p', null, `Failed ${params.id} ${search.tab}`),
      default: ({ children }) => children,
    },
    page: { loader: () => ({ value: field.promise }), default: () => null },
  })

  const read = readDocument(await handle(request('/0012?tab=one&tab=two')))
  await read('Loading 0012 one,two')
  field.reject(failure)
  expect(await read()).toContain('Failed 0012 one,two')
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

function captureWarnings(mode: 'development' | 'production') {
  vi.stubEnv('NODE_ENV', mode)
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

  onTestFinished(() => {
    warn.mockRestore()
    vi.unstubAllEnvs()
  })

  return warn
}

test.each(['development', 'production'] as const)(
  'malformed query encoding produces a generic 400 before store creation or loader execution in %s',
  async (mode) => {
    const warn = captureWarnings(mode)
    const reportError = vi.fn()
    const store = vi.fn(createDefaultStore)
    const loader = vi.fn(() => ({}))
    const render = vi.fn(async () => new Response('Rendered'))
    const modules = {
      shell: { default: () => null, loader },
      'page.tsx': { default: () => null },
    }
    const handle = createRequestHandler({
      routes: defineRoutes([layout('shell', [route('items/:id', 'page.tsx')])]),
      modules,
      createStore: store,
      render,
      reportError,
    })

    const warning = '[Waypoint] Route "/items/:id" rejected a request (400). Malformed query encoding.'
    for (const query of ['?size=%', '?bad%FF=value', '?size=%C3%28']) {
      for (const init of [{}, { headers: { Accept: 'text/x-component' } }, { method: 'HEAD' }]) {
        const incoming = request('/items/private-id' + query, init)
        incoming.headers.set('Authorization', 'Bearer private-token')
        const response = await handle(incoming)

        expect(response.status).toBe(400)
        expect(response.headers.get('Content-Type')).toBe('text/html; charset=utf-8')
        if (init.method === 'HEAD') expect(response.body).toBeNull()
        else {
          expect(await response.text()).toBe(
            '<!DOCTYPE html><html><head><meta charSet="utf-8"/></head><body><h1>Bad Request</h1></body></html>',
          )
        }

        expect(warn.mock.calls).toEqual(mode === 'development' ? [[warning]] : [])
        warn.mockClear()
      }
    }

    expect(reportError).not.toHaveBeenCalled()
    expect(store).not.toHaveBeenCalled()
    expect(loader).not.toHaveBeenCalled()
    expect(render).not.toHaveBeenCalled()
  },
)
