import type { ReactNode } from 'react'

import type { ActionArgs, RequestMiddleware } from '../../src'
import type { RouteNode } from '../../src/routing/route-tree'
import type { ModuleTable } from '../../src/server/module-binding'
import type { RenderDocument } from '../../src/server/request'
import type { DefaultStore } from '../../src/store'
import type { DocumentModules } from '../fixtures/document-modules'

import { createElement, Fragment } from 'react'
import { renderToReadableStream } from 'react-dom/server'
import { describe, expect, test, vi } from 'vitest'

import { action, createContextKey, defineRoutes, index, layout, response, route } from '../../src'
import { actionFieldName } from '../../src/actions/form-fields'
import { actionIdentity } from '../../src/actions/protocol'
import { actionOwnerId } from '../../src/server/actions'
import { createRequestHandler } from '../../src/server/request'
import { createDefaultStore } from '../../src/store'
import { renderRouteModules } from '../fixtures/module-boundaries'
import { deferred } from '../helpers/async'

const viewer = createContextKey<string>('viewer')

/** Name an action of the first node that uses `file`, as the page that renders the node names it in its forms. */
async function actionOf(routes: readonly RouteNode[], file: string, name: string) {
  return actionIdentity(
    await actionOwnerId(
      routes,
      routes.find((node) => node.file === file)!,
    ),
    name,
  )
}

/** The empty hidden field that names the action in a Form. */
function named(identity: string): [string, string] {
  return [actionFieldName(identity), '']
}

/**
 * Submit a form the way a browser does without JavaScript: a URL-encoded POST from this site whose fields name the
 * action. An empty header value leaves that header out.
 */
function submit(path: string, fields: [string, string][], headers: Record<string, string> = {}) {
  const request = new Request(new URL(path, 'https://example.com'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Origin: 'https://example.com',
      'Sec-Fetch-Site': 'same-origin',
      ...headers,
    },
    body: new URLSearchParams(fields),
  })

  for (const [name, value] of Object.entries(headers)) {
    if (value === '') request.headers.delete(name)
  }

  return request
}

/** Render the matched routes, then the submission the page answers, so a test can read both. */
function createFormHandler<Results extends Record<string, unknown>, Selectors extends Record<string, unknown>>(
  routes: readonly RouteNode[],
  modules: DocumentModules<Results, Selectors, DefaultStore>,
  middleware: RequestMiddleware[] = [],
) {
  const render: RenderDocument = async (document, lifetime, request) => {
    const content = createElement(
      Fragment,
      null,
      renderRouteModules(document),
      createElement('pre', { id: 'submission' }, JSON.stringify(document.submission ?? null)),
      createElement('pre', { id: 'method' }, request.method),
    )
    const stream = await renderToReadableStream(content, { signal: lifetime.signal, onError: lifetime.onError })
    void stream.allReady.then(lifetime.finishSelections, lifetime.finishSelections)

    return new Response(stream, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })
  }

  return createRequestHandler({
    routes,
    modules: modules as ModuleTable,
    createStore: createDefaultStore,
    render,
    middleware,
  })
}

function submissionIn(html: string) {
  const json = /<pre id="submission">([^<]*)<\/pre>/.exec(html)![1]!.replaceAll('&quot;', '"')
  return JSON.parse(json) as unknown
}

/** A project service that persists between requests, with a signed-in shell and a rename action. */
async function projectsApp(applicationMiddleware: RequestMiddleware[] = []) {
  const names = new Map([
    ['alpha', 'Alpha'],
    ['secret', 'Classified'],
  ])
  const events: string[] = []
  const loads = vi.fn()

  const routes = defineRoutes([layout('shell', [route('projects/:id', 'project')])])

  const handle = createFormHandler(
    routes,
    {
      shell: {
        middleware: [
          async ({ request, context }, next) => {
            const name = request.headers.get('X-Viewer')
            if (!name) return Response.redirect(new URL('/sign-in', request.url), 303)

            context.set(viewer, name)
            events.push('shell before')
            await next()
            events.push('shell after')
          },
        ],
        default: ({ children }: { children: ReactNode }) => children,
      },
      project: {
        middleware: [
          ({ params, context }) => {
            if (params.id === 'secret' && context.get(viewer) !== 'Grace') {
              return new Response('Not a reader', { status: 403 })
            }
          },
        ],
        actions: {
          rename: action({
            preserve: ['name'],
            handler(input: { name: string; password?: string }, { params, context }: ActionArgs) {
              if (context.get(viewer) !== 'Ada') throw new Response('Members only', { status: 403 })

              if (!params.id) throw new Error('Missing project ID')
              const name = typeof input?.name === 'string' && input.name.trim()
              if (!name) return response({ issues: [{ message: 'Enter a name.', path: ['name'] }] }, { status: 422 })

              events.push('rename')
              names.set(params.id, name)
              return { name }
            },
          }),
          note: action({
            revalidate: false,
            handler: ({ text }: { text: string }) => ({ text: text.trim() }),
          }),
        },
        loader: ({ params, request }) => {
          loads(request.method)
          return { name: params.id && names.get(params.id) }
        },
        default: ({ data }) => createElement('h1', null, String(data.name)),
      },
    },
    applicationMiddleware,
  )

  const rename = await actionOf(routes, 'project', 'rename')
  const note = await actionOf(routes, 'project', 'note')

  return { handle, names, events, loads, rename, note, routes }
}

describe('a native form submission', () => {
  test('runs the action after middleware and answers a success with a redirect to the page', async () => {
    const app = await projectsApp()

    const response = await app.handle(
      submit('/projects/alpha?tab=settings', [named(app.rename), ['name', ' Apollo ']], { 'X-Viewer': 'Ada' }),
    )

    // Post/Redirect/Get: reloading the page the browser lands on doesn't submit the form again.
    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe('/projects/alpha?tab=settings')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(app.events).toEqual(['shell before', 'rename', 'shell after'])
    expect(app.names.get('alpha')).toBe('Apollo')
    expect(app.loads).not.toHaveBeenCalled()
  })

  test('of an action that doesn’t revalidate still redirects to the page, which loads its data again', async () => {
    const app = await projectsApp()

    const response = await app.handle(
      submit('/projects/alpha', [named(app.note), ['text', 'Saved']], { 'X-Viewer': 'Ada' }),
    )

    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe('/projects/alpha')
    expect(response.headers.has('X-Waypoint-Action-Revalidate')).toBe(false)
  })

  test('answers invalid fields with the page, its issues and the preserved fields, without mutating', async () => {
    const app = await projectsApp()

    const response = await app.handle(
      submit('/projects/alpha', [named(app.rename), ['name', '   '], ['password', 'hunter2']], { 'X-Viewer': 'Ada' }),
    )
    const html = await response.text()

    expect(response.status).toBe(422)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(html).toContain('<h1>Alpha</h1>')
    expect(submissionIn(html)).toEqual({
      owner: app.rename.split(':')[0],
      name: 'rename',
      issues: [{ message: 'Enter a name.', path: ['name'] }],
      values: { name: '   ' },
    })
    // The page runs the shell's middleware again for a GET, inside the POST's middleware.
    expect(app.events).toEqual(['shell before', 'shell before', 'shell after', 'shell after'])
    expect(app.names.get('alpha')).toBe('Alpha')
    // The action doesn't preserve the password, so the page never receives it.
    expect(html).not.toContain('hunter2')
  })

  test('preserves only named fields in their original order when the handler edits its input', async () => {
    const routes = defineRoutes([index('home')])
    const save = action({
      preserve: ['tag'],
      handler(input: { tag: string | string[]; secret: string }) {
        if (Array.isArray(input.tag)) input.tag.reverse()
        return response({ issues: [{ message: 'Choose one tag.' }] }, { status: 'unprocessable_content' })
      },
    })
    const handle = createFormHandler(routes, { home: { actions: { save }, default: () => 'Home' } })
    const answer = await handle(
      submit('/', [
        named(await actionOf(routes, 'home', 'save')),
        ['tag', 'first'],
        ['secret', 'private'],
        ['tag', ''],
        ['tag', 'last'],
      ]),
    )
    const html = await answer.text()

    expect(answer.status).toBe(422)
    expect(submissionIn(html)).toMatchObject({ values: { tag: ['first', '', 'last'] } })
    expect(html).not.toContain('private')
  })

  test('shows no submitted value again unless the action preserves it', async () => {
    const routes = defineRoutes([index('home')])
    const handle = createFormHandler(routes, {
      home: {
        actions: {
          signIn: action({
            handler() {
              return response(
                { issues: [{ message: 'Enter an email.', path: ['email'] }] },
                { status: 'unprocessable_content' },
              )
            },
          }),
        },
        default: () => 'Home',
      },
    })

    const fields: [string, string][] = [
      named(await actionOf(routes, 'home', 'signIn')),
      ['email', 'ada'],
      ['password', 'hunter2'],
    ]
    const answer = await handle(submit('/', fields))
    const html = await answer.text()

    expect(answer.status).toBe(422)
    expect(submissionIn(html)).toEqual({
      owner: expect.any(String),
      name: 'signIn',
      issues: [{ message: 'Enter an email.', path: ['email'] }],
      values: {},
    })
    expect(html).not.toContain('hunter2')
  })

  test('renders the invalid page’s loaders and views from a GET of the same URL', async () => {
    const app = await projectsApp()

    const response = await app.handle(
      submit('/projects/alpha', [named(app.rename), ['name', '']], { 'X-Viewer': 'Ada' }),
    )

    expect(await response.text()).toContain('<pre id="method">GET</pre>')
    expect(app.loads).toHaveBeenCalledExactlyOnceWith('GET')
  })

  test.each(['returns', 'throws'])(
    'application middleware %s a 303 to deny a native form before next()',
    async (mode) => {
      const app = await projectsApp([
        () => {
          const redirect = Response.redirect('https://example.com/sign-in', 303)
          if (mode === 'throws') throw redirect
          return redirect
        },
      ])
      const request = submit('/projects/alpha', [named(app.rename), ['name', 'Denied']])
      const response = await app.handle(request)

      expect(response.status).toBe(303)
      expect(response.headers.get('Location')).toBe('https://example.com/sign-in')
      expect(response.headers.has('X-Waypoint-Redirect')).toBe(false)
      expect(request.bodyUsed).toBe(false)
      expect(app.events).toEqual([])
      expect(app.loads).not.toHaveBeenCalled()
      expect(app.names.get('alpha')).toBe('Alpha')
    },
  )

  test('a redirect from middleware is an ordinary HTTP redirect', async () => {
    const app = await projectsApp()

    const response = await app.handle(submit('/projects/alpha', [named(app.rename), ['name', 'Apollo']]))

    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe('https://example.com/sign-in')
    expect(response.headers.has('X-Waypoint-Redirect')).toBe(false)
    expect(app.events).toEqual([])
  })

  test.each([301, 302, 307, 308] as const)(
    'a %i redirect becomes a 303, so the browser doesn’t send the form again to its location',
    async (status) => {
      const routes = defineRoutes([index('home')])
      const handle = createFormHandler(
        routes,
        {
          home: {
            actions: {
              leave: action({
                handler() {
                  throw Response.redirect('https://login.example/start', status)
                },
              }),
            },
            default: () => 'Home',
          },
        },
        [
          async (_args, next) => {
            const response = await next()
            return new Response(response.body, {
              status: response.status,
              headers: [...response.headers, ['Set-Cookie', 'flash=left; Path=/']],
            })
          },
        ],
      )

      const response = await handle(submit('/', [named(await actionOf(routes, 'home', 'leave'))]))

      expect(response.status).toBe(303)
      expect(response.headers.get('Location')).toBe('https://login.example/start')
      expect(response.headers.get('Set-Cookie')).toBe('flash=left; Path=/')
      expect(response.headers.get('Cache-Control')).toBe('no-store')
    },
  )

  test('no cache keeps an answer to a submission, whatever cache policy middleware sets', async () => {
    const app = await projectsApp([
      async (_args, next) => {
        const response = await next()
        response.headers.set('Cache-Control', 'public, max-age=60')
        response.headers.set('CDN-Cache-Control', 'max-age=600')
      },
    ])

    const invalid = await app.handle(
      submit('/projects/alpha', [named(app.rename), ['name', '']], { 'X-Viewer': 'Ada' }),
    )
    const denied = await app.handle(
      submit('/projects/alpha', [named(app.rename), ['name', 'Apollo']], { 'X-Viewer': 'Grace' }),
    )

    for (const response of [invalid, denied]) {
      expect(response.headers.get('Cache-Control')).toBe('no-store')
      expect(response.headers.has('CDN-Cache-Control')).toBe(false)
    }
  })

  test('route middleware that denies a reader denies an invalid submission before its page renders', async () => {
    const app = await projectsApp()

    // The middleware checks readers whatever the method, so it denies the POST before the action runs.
    const response = await app.handle(
      submit('/projects/secret', [named(app.rename), ['name', '']], { 'X-Viewer': 'Ada' }),
    )

    expect(response.status).toBe(403)
    expect(await response.text()).not.toContain('Classified')
    expect(app.loads).not.toHaveBeenCalled()
  })

  test('a Response the handler throws answers the submission as it is', async () => {
    const app = await projectsApp()

    const response = await app.handle(
      submit('/projects/alpha', [named(app.rename), ['name', 'Apollo']], { 'X-Viewer': 'Grace' }),
    )

    expect(response.status).toBe(403)
    expect(await response.text()).toBe('Members only')
    expect(app.names.get('alpha')).toBe('Alpha')
  })

  test('an asynchronously returned Response answers both a native form and a hydrated action as HTTP', async () => {
    const routes = defineRoutes([index('home')])
    const handle = createFormHandler(routes, {
      home: {
        actions: {
          save: action({
            async handler() {
              const headers = new Headers({ 'X-Record': '42' })
              headers.append('Set-Cookie', 'first=a; Path=/')
              headers.append('Set-Cookie', 'second=b; Path=/')
              return Response.json({ data: 'Created' }, { status: 201, statusText: 'Created', headers })
            },
          }),
        },
        default: () => 'Home',
      },
    })
    const identity = await actionOf(routes, 'home', 'save')
    const form = submit('/', [named(identity)])
    const hydrated = new Request(form.url, {
      method: 'POST',
      headers: { Origin: 'https://example.com', 'Content-Type': 'application/json', 'X-Waypoint-Action': identity },
      body: '{}',
    })

    for (const request of [form, hydrated]) {
      const answer = await handle(request)
      expect(answer.status).toBe(201)
      expect(answer.statusText).toBe('Created')
      expect(answer.headers.get('X-Record')).toBe('42')
      expect(answer.headers.getSetCookie()).toEqual(['first=a; Path=/', 'second=b; Path=/'])
      expect(answer.headers.get('X-Waypoint-Action-Result')).toBe(request === hydrated ? 'native' : null)
      expect(await answer.json()).toEqual({ data: 'Created' })
    }
  })

  test('an unexpected error answers with the 500 page', async () => {
    const report = vi.spyOn(console, 'error').mockImplementation(() => {})
    const routes = defineRoutes([index('home')])
    const handle = createFormHandler(routes, {
      home: {
        actions: {
          save: action({
            handler() {
              throw new Error('database password is hunter2')
            },
          }),
        },
        default: () => 'Home',
      },
    })

    try {
      const response = await handle(submit('/', [named(await actionOf(routes, 'home', 'save'))]))

      expect(response.status).toBe(500)
      expect(await response.text()).not.toContain('hunter2')
    } finally {
      report.mockRestore()
    }
  })

  test('the submit button’s name and value and repeated fields reach the handler as the form sent them', async () => {
    const handler = vi.fn()
    const routes = defineRoutes([index('home')])
    const handle = createFormHandler(routes, {
      home: {
        actions: { save: action({ handler }) },
        default: () => 'Home',
      },
    })

    const fields: [string, string][] = [
      ['label', 'design'],
      named(await actionOf(routes, 'home', 'save')),
      ['note', ''],
      ['label', 'launch'],
      ['intent', 'archive'],
    ]
    await handle(submit('/', fields))

    expect(handler).toHaveBeenCalledWith(
      { label: ['design', 'launch'], note: '', intent: 'archive' },
      expect.anything(),
    )
  })

  test('a form with no fields of its own sends an empty object to the handler', async () => {
    const handler = vi.fn()
    const routes = defineRoutes([index('home')])
    const handle = createFormHandler(routes, {
      home: {
        actions: { clear: action({ handler }) },
        default: () => 'Home',
      },
    })

    // The only field names the action, which Waypoint removes before the handler sees the fields.
    const response = await handle(submit('/', [named(await actionOf(routes, 'home', 'clear'))]))

    expect(response.status).toBe(303)
    expect(handler).toHaveBeenCalledWith({}, expect.anything())
  })

  test('a handler can stop after a disconnect during its own asynchronous validation', async () => {
    const checking = deferred<void>()
    const release = deferred<boolean>()
    const handler = vi.fn()
    const routes = defineRoutes([index('home')])
    const handle = createFormHandler(routes, {
      home: {
        actions: {
          save: action({
            async handler(_, { request }) {
              checking.resolve()
              const valid = await release.promise
              if (valid && !request.signal.aborted) handler()
            },
          }),
        },
        default: () => 'Home',
      },
    })

    const disconnect = new AbortController()
    const request = submit('/', [named(await actionOf(routes, 'home', 'save'))])
    const pending = handle(new Request(request, { signal: disconnect.signal }))

    await checking.promise
    disconnect.abort(new Error('Disconnected'))
    release.resolve(true)

    await expect(pending).rejects.toBe(disconnect.signal.reason)
    await new Promise((resolve) => setTimeout(resolve))
    expect(handler).not.toHaveBeenCalled()
  })
})

const reader = createContextKey<boolean>('reader')
const depositor = createContextKey<string>('depositor')

/**
 * A vault anyone signed in can deposit into, but only readers can see. Application middleware signs visitors in on
 * every request and checks readers only for a GET. Route middleware notes the depositor only for a POST.
 */
async function vaultApp(applicationMiddleware: RequestMiddleware[] = []) {
  const passes: string[] = []
  const loads = vi.fn()
  const handler = vi.fn(() => ({ deposited: true }))
  const routes = defineRoutes([route('vault', 'vault')])

  const handle = createFormHandler(
    routes,
    {
      vault: {
        middleware: [
          ({ request, context }) => {
            passes.push(`vault ${request.method}`)
            if (request.method === 'POST') context.set(depositor, request.headers.get('X-Viewer') ?? 'nobody')
            if (request.method === 'GET' && !context.get(reader)) return new Response('Not a reader', { status: 403 })
          },
        ],
        actions: {
          deposit: action({
            handler(input: { amount: string | number }) {
              const amount = typeof input?.amount === 'string' ? Number(input.amount) : input?.amount
              if (!Number.isFinite(amount) || amount <= 0) {
                return response(
                  { issues: [{ path: ['amount'], message: 'Deposit a positive amount.' }] },
                  { status: 'unprocessable_content' },
                )
              }

              return handler()
            },
          }),
        },
        loader: ({ request, context }) => {
          loads(request.method)

          let noted = 'no depositor'
          try {
            noted = context.get(depositor)
          } catch {}

          return { balance: 'Vault balance 1000', noted }
        },
        default: ({ data }) => createElement('h1', null, `${data.balance}, ${data.noted}`),
      },
    },
    [
      ({ request, context }) => {
        passes.push(`application ${request.method}`)
        context.set(reader, request.headers.get('X-Viewer') === 'Grace')
      },
      ...applicationMiddleware,
    ],
  )

  return { handle, passes, loads, handler, deposit: await actionOf(routes, 'vault', 'deposit') }
}

describe('the page that answers an invalid native submission', () => {
  test('runs the middleware again for a GET, so a visitor who can deposit but not read sees no loader data', async () => {
    const app = await vaultApp()

    const response = await app.handle(submit('/vault', [named(app.deposit), ['amount', '-5']], { 'X-Viewer': 'Ada' }))

    expect(response.status).toBe(403)
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(await response.text()).not.toContain('Vault balance')
    expect(app.loads).not.toHaveBeenCalled()
    expect(app.handler).not.toHaveBeenCalled()
    expect(app.passes).toEqual(['application POST', 'vault POST', 'application GET', 'vault GET'])
  })

  test('a valid deposit from the same visitor still runs once and redirects', async () => {
    const app = await vaultApp()

    const response = await app.handle(submit('/vault', [named(app.deposit), ['amount', '5']], { 'X-Viewer': 'Ada' }))

    expect(response.status).toBe(303)
    expect(app.handler).toHaveBeenCalledOnce()
    expect(app.passes).toEqual(['application POST', 'vault POST'])
  })

  test('shows a reader the page from a new request context, which only the GET’s middleware sets', async () => {
    const app = await vaultApp()

    const response = await app.handle(submit('/vault', [named(app.deposit), ['amount', '-5']], { 'X-Viewer': 'Grace' }))

    expect(response.status).toBe(422)
    // Application middleware set the reader again for the GET. The depositor was set only for the POST.
    expect(await response.text()).toContain('<h1>Vault balance 1000, no depositor</h1>')
    expect(app.loads).toHaveBeenCalledExactlyOnceWith('GET')
    expect(app.handler).not.toHaveBeenCalled()
  })

  test('seals the GET pass’s context before its loaders run', async () => {
    let changeReader: () => void
    const started = deferred<void>()
    const app = await vaultApp([
      ({ request, context }) => {
        if (request.method === 'GET') changeReader = () => context.set(reader, false)
      },
    ])

    app.loads.mockImplementationOnce(() => started.resolve())
    const answering = app.handle(submit('/vault', [named(app.deposit), ['amount', '-5']], { 'X-Viewer': 'Grace' }))

    await started.promise
    expect(() => changeReader()).toThrow('Cannot set request context "reader" after loaders start.')

    const response = await answering
    expect(response.status).toBe(422)
    expect(await response.text()).toContain('Vault balance 1000')
  })

  test('starts no page when the GET pass continues after its replacement response ends', async () => {
    const waiting = deferred<void>()
    const release = deferred<void>()
    let downstream!: Promise<Response>
    const app = await vaultApp([
      async ({ request }, next) => {
        if (request.method !== 'GET') return
        downstream = next()
        await waiting.promise
        return new Response('Reading timed out', { status: 503 })
      },
      async ({ request }) => {
        if (request.method !== 'GET') return
        waiting.resolve()
        await release.promise
      },
    ])

    const response = await app.handle(submit('/vault', [named(app.deposit), ['amount', '-5']], { 'X-Viewer': 'Grace' }))
    expect(response.status).toBe(503)
    expect(await response.text()).toBe('Reading timed out')

    release.resolve()
    expect((await downstream).status).toBe(500)
    expect(app.loads).not.toHaveBeenCalled()
    expect(app.handler).not.toHaveBeenCalled()
  })

  test('application middleware that denies the GET denies the submission', async () => {
    const app = await vaultApp([
      ({ request }) => {
        if (request.method === 'GET') return new Response('Reading is closed', { status: 403 })
      },
    ])

    const response = await app.handle(submit('/vault', [named(app.deposit), ['amount', '-5']], { 'X-Viewer': 'Grace' }))

    expect(response.status).toBe(403)
    expect(await response.text()).toBe('Reading is closed')
    expect(app.loads).not.toHaveBeenCalled()
  })

  test('a redirect from the GET’s middleware answers the submission with a 303', async () => {
    const app = await vaultApp([
      ({ request }) => {
        if (request.method === 'GET') return Response.redirect('https://example.com/sign-in', 302)
      },
    ])

    const response = await app.handle(submit('/vault', [named(app.deposit), ['amount', '-5']], { 'X-Viewer': 'Grace' }))

    expect(response.status).toBe(303)
    expect(response.headers.get('Location')).toBe('https://example.com/sign-in')
    expect(response.headers.get('Cache-Control')).toBe('no-store')
    expect(app.loads).not.toHaveBeenCalled()
  })

  test('the answer keeps headers that middleware set in either pass', async () => {
    const app = await vaultApp([
      async ({ request }, next) => {
        const response = await next()
        response.headers.append('Set-Cookie', `${request.method.toLowerCase()}=1; Path=/`)
      },
    ])

    const response = await app.handle(submit('/vault', [named(app.deposit), ['amount', '-5']], { 'X-Viewer': 'Grace' }))

    expect(response.status).toBe(422)
    expect(response.headers.getSetCookie()).toEqual(['get=1; Path=/', 'post=1; Path=/'])
    expect(response.headers.get('Cache-Control')).toBe('no-store')
  })

  test('an invalid call from Waypoint’s fetch answers with its issues and runs the middleware once', async () => {
    const app = await vaultApp()
    const request = new Request('https://example.com/vault', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Waypoint-Action': app.deposit,
        'X-Viewer': 'Ada',
        'Sec-Fetch-Site': 'same-origin',
      },
      body: JSON.stringify({ amount: -5 }),
    })

    const response = await app.handle(request)

    expect(response.status).toBe(422)
    expect(await response.json()).toEqual({ issues: [{ message: 'Deposit a positive amount.', path: ['amount'] }] })
    expect(app.passes).toEqual(['application POST', 'vault POST'])
  })

  test('starts no loaders after the client disconnects while the GET’s middleware runs', async () => {
    const reading = deferred<void>()
    const release = deferred<void>()
    const app = await vaultApp([
      async ({ request }) => {
        if (request.method !== 'GET') return
        reading.resolve()
        await release.promise
      },
    ])

    const disconnect = new AbortController()
    const request = submit('/vault', [named(app.deposit), ['amount', '-5']], { 'X-Viewer': 'Grace' })
    const pending = app.handle(new Request(request, { signal: disconnect.signal }))

    await reading.promise
    disconnect.abort(new Error('Disconnected'))
    release.resolve()

    await expect(pending).rejects.toBe(disconnect.signal.reason)
    await new Promise((resolve) => setTimeout(resolve))
    expect(app.loads).not.toHaveBeenCalled()
  })
})

describe('an invalid native submission to a route whose loader chooses the response', () => {
  /** A signup page whose loader answers with a status and cookie, or redirects a visitor who already signed up. */
  async function signupApp() {
    const routes = defineRoutes([route('signup', 'signup')])
    const handle = createFormHandler(routes, {
      signup: {
        loader({ request }) {
          if (request.headers.has('X-Member')) return Response.redirect('https://example.com/welcome', 302)

          return response(
            { seats: 3 },
            { status: 202, headers: { 'Set-Cookie': 'visit=1', 'Cache-Control': 'public, max-age=60' } },
          )
        },
        actions: {
          join: action({
            handler(input: { email: string }) {
              if (!input?.email?.includes('@')) {
                return response({ issues: [{ message: 'Enter an email address.' }] }, { status: 422 })
              }
              return {}
            },
          }),
        },
        default: ({ data }) => createElement('h1', null, `${data.seats} seats left`),
      },
    })

    return { handle, join: await actionOf(routes, 'signup', 'join') }
  }

  test('answers 422 with the routes’ headers, and is never stored', async () => {
    const app = await signupApp()

    const page = await app.handle(submit('/signup', [named(app.join), ['email', 'not an email']]))

    expect(page.status).toBe(422)
    expect(page.headers.getSetCookie()).toEqual(['visit=1'])
    expect(page.headers.get('Cache-Control')).toBe('no-store')
    expect(await page.text()).toContain('3 seats left')
  })

  test('follows a loader’s redirect with a GET', async () => {
    const app = await signupApp()

    const page = await app.handle(submit('/signup', [named(app.join), ['email', 'x']], { 'X-Member': '1' }))

    expect(page.status).toBe(303)
    expect(page.headers.get('Location')).toBe('https://example.com/welcome')
    expect(page.headers.get('Cache-Control')).toBe('no-store')
  })
})

describe('native form submission checks', () => {
  const guard = vi.fn()
  const handler = vi.fn()
  const routes = defineRoutes([layout('projects', [index('overview'), route('settings', 'settings')])])
  const archive = (owner: string) => ({
    archive: action({
      handler: () => {
        handler(owner)
      },
    }),
  })
  const handle = createFormHandler(
    routes,
    {
      projects: { actions: archive('layout'), default: ({ children }: { children: ReactNode }) => children },
      overview: { actions: archive('index'), default: () => 'Overview' },
      settings: { actions: archive('settings'), default: () => 'Settings' },
    },
    [guard],
  )
  const overview = actionOf(routes, 'overview', 'archive')
  const identity = '0123456789abcdef0123456789abcdef:archive'

  test('a layout and an index that share a URL each run their own action', async () => {
    handler.mockClear()

    await handle(submit('/', [named(await actionOf(routes, 'projects', 'archive'))]))
    await handle(submit('/', [named(await overview)]))

    expect(handler.mock.calls).toEqual([['layout'], ['index']])
  })

  test('trusts the browser’s same-origin check when a proxy rewrites the Host', async () => {
    handler.mockClear()

    const response = await handle(submit('/', [named(await overview)], { Origin: 'https://app.example' }))

    expect(response.status).toBe(303)
    expect(handler).toHaveBeenCalledOnce()
  })

  test('accepts a submission the user repeated, such as by reloading the page it answered', async () => {
    handler.mockClear()

    const response = await handle(submit('/', [named(await overview)], { 'Sec-Fetch-Site': 'none' }))

    expect(response.status).toBe(303)
    expect(handler).toHaveBeenCalledOnce()
  })

  test('compares the whole origin when the browser sends no fetch metadata', async () => {
    handler.mockClear()

    const response = await handle(submit('/', [named(await overview)], { 'Sec-Fetch-Site': '' }))

    expect(response.status).toBe(303)
    expect(handler).toHaveBeenCalledOnce()
  })

  test('trusts the browser’s same-origin check when the page’s referrer policy hides its origin', async () => {
    handler.mockClear()

    const response = await handle(submit('/', [named(await overview)], { Origin: 'null' }))

    expect(response.status).toBe(303)
    expect(handler).toHaveBeenCalledOnce()
  })

  test.each([
    ['from another site', 403, { 'Sec-Fetch-Site': 'cross-site' }],
    ['from a sibling subdomain', 403, { 'Sec-Fetch-Site': 'same-site' }],
    ['from another origin', 403, { Origin: 'https://attacker.example', 'Sec-Fetch-Site': '' }],
    ['from the same host over HTTP', 403, { Origin: 'http://example.com', 'Sec-Fetch-Site': '' }],
    ['from the same host on another port', 403, { Origin: 'https://example.com:8443', 'Sec-Fetch-Site': '' }],
    ['from a sibling subdomain’s origin', 403, { Origin: 'https://app.example.com', 'Sec-Fetch-Site': '' }],
    ['from an opaque origin', 403, { Origin: 'null', 'Sec-Fetch-Site': '' }],
    // Any site can submit a form, so a submission that doesn't say where it came from isn't trusted.
    ['with neither fetch metadata nor an origin', 403, { Origin: '', 'Sec-Fetch-Site': '' }],
    ['as multipart form data', 415, { 'Content-Type': 'multipart/form-data; boundary=x' }],
    ['as plain text', 415, { 'Content-Type': 'text/plain' }],
  ])('rejects a submission %s before route middleware runs', async (_case, status, headers) => {
    guard.mockClear()
    handler.mockClear()

    const response = await handle(submit('/', [named(await overview)], headers))

    expect(response.status).toBe(status)
    expect(guard).toHaveBeenCalledOnce()
    expect(handler).not.toHaveBeenCalled()
  })

  test.each([
    ['without the action field', []],
    ['that names two actions', [named(identity), named(identity)]],
    ['with a malformed identity', [named('archive')]],
    ['that names its action in a field value', [['$waypoint-action', identity]]],
  ] as [string, [string, string][]][])(
    'rejects a submission %s before route middleware runs',
    async (_case, fields) => {
      guard.mockClear()

      const response = await handle(submit('/', fields))

      expect(response.status).toBe(400)
      expect(guard).toHaveBeenCalledOnce()
    },
  )

  test('reads the action only from the body', async () => {
    guard.mockClear()
    const query = new URLSearchParams([named(await overview)])

    const response = await handle(submit(`/?${query}`, [['note', 'x']]))

    expect(response.status).toBe(400)
    expect(guard).toHaveBeenCalledOnce()
  })

  test('rejects a body larger than 1 MiB before route middleware runs', async () => {
    guard.mockClear()

    const response = await handle(submit('/', [named(await overview), ['note', 'x'.repeat(1024 * 1024)]]))

    expect(response.status).toBe(413)
    expect(guard).toHaveBeenCalledOnce()
  })

  test.each([
    ['an undeclared name', 'overview', 'missing'],
    ['an inherited property', 'overview', 'toString'],
    ['a route outside the matched chain', 'settings', 'archive'],
  ])('answers %s with a 404 page', async (_case, file, name) => {
    handler.mockClear()

    const response = await handle(submit('/', [named(await actionOf(routes, file, name))]))

    expect(response.status).toBe(404)
    expect(handler).not.toHaveBeenCalled()
  })

  test('Waypoint’s fetch can’t send URL-encoded fields, so the JSON protocol is unchanged', async () => {
    guard.mockClear()

    const response = await handle(submit('/', [named(await overview)], { 'X-Waypoint-Action': await overview }))

    expect(response.status).toBe(415)
    expect(guard).toHaveBeenCalledOnce()
  })
})
