import type { NavigationController, NavigationState } from '@reduxjs/waypoint/internal/navigation'

import { idleNavigation } from '@reduxjs/waypoint/internal/navigation'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { deferred } from '../../waypoint/test/helpers/async'
import { callAction } from '../src/runtime/shared/route-actions'

const owner = '0123456789abcdef0123456789abcdef'
const actions = { owner, names: ['rename'], url: '/projects/alpha' }
const successHeaders = { 'Content-Type': 'application/json', 'X-Waypoint-Action-Result': 'success' }
const invalidHeaders = { 'X-Waypoint-Action-Result': 'invalid' }

/**
 * A controller showing one visit to `page`. The page only describes the visit, since visits don't compare URLs. The
 * page shows an action's change when the test calls `refreshed()`.
 */
function controllerOn(page: string) {
  let current = { page }
  let navigation: NavigationState = idleNavigation
  const refresh = deferred<void>()

  const controller = {
    revalidate: vi.fn(async () => {}),
    revalidateAfterAction: vi.fn(() => refresh.promise),
    navigate: vi.fn(),
    follow: vi.fn(),
    submit: vi.fn(),
    subscribe: () => () => {},
    getSnapshot: () => navigation,
    currentVisit: () => current,
  } satisfies NavigationController

  return {
    controller,
    moveTo(next: string) {
      current = { page: next }
    },
    startNavigation(destination: string) {
      navigation = { state: 'loading', destination, action: 'push' }
    },
    startRefresh() {
      navigation = { state: 'loading', destination: page, action: 'revalidate' }
    },
    refreshed: () => refresh.resolve(),
  }
}

/** Resolve with `'waiting'` if the promise is still pending after the next task, or `'settled'` otherwise. */
function settledYet(promise: Promise<unknown>) {
  return Promise.race([promise.then(() => 'settled'), new Promise((resolve) => setTimeout(resolve, 0, 'waiting'))])
}

function answer(response: Response) {
  const fetch = vi.fn(async () => response)
  vi.stubGlobal('fetch', fetch)
  return fetch
}

/** A success whose answer names a revalidation policy. `none` declines the refresh. */
function successWithPolicy(data: unknown, policy = 'none') {
  return Response.json({ data }, { headers: { ...successHeaders, 'X-Waypoint-Action-Revalidate': policy } })
}

function redirectTo(location: string) {
  return new Response(null, { status: 204, headers: { 'X-Waypoint-Redirect': location } })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

test('posts the input as JSON to the page and resolves a success once the page shows its change', async () => {
  const fetch = answer(Response.json({ data: { name: 'Apollo' } }, { headers: successHeaders }))
  const browser = controllerOn('/projects/alpha')

  const calling = callAction(browser.controller, actions, 'rename', { name: 'Apollo' })
  expect(await settledYet(calling)).toBe('waiting')
  expect(browser.controller.revalidateAfterAction).toHaveBeenCalledOnce()

  browser.refreshed()
  expect(await calling).toEqual({ status: 'success', data: { name: 'Apollo' } })
  expect(browser.controller.revalidate).not.toHaveBeenCalled()
  expect(fetch).toHaveBeenCalledExactlyOnceWith('/projects/alpha', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Waypoint-Action': `${owner}:rename` },
    body: '{"name":"Apollo"}',
    redirect: 'manual',
    cache: 'no-store',
  })
})

test.each([
  [
    'validation issues',
    Response.json({ issues: [{ message: 'Enter a name.' }] }, { status: 422, headers: invalidHeaders }),
    'invalid',
  ],
  ['a 422 that Waypoint didn’t send', new Response('Unprocessable', { status: 422 }), 'failed'],
  ['the handler’s own JSON error', Response.json({ issues: [] }, { status: 422 }), 'failed'],
  ['a denial', new Response('Forbidden', { status: 403 }), 'failed'],
])('answers %s without refreshing the page', async (_case, response, status) => {
  answer(response)
  const { controller } = controllerOn('/projects/alpha')

  const result = await callAction(controller, actions, 'rename', { name: '' })

  expect(result.status).toBe(status)
  expect(controller.revalidateAfterAction).not.toHaveBeenCalled()
})

test('an unmarked middleware success rejects without recording a mutation', async () => {
  const fetch = answer(Response.json({ data: 'A document, not action data' }))
  const { controller } = controllerOn('/projects/alpha')

  await expect(callAction(controller, actions, 'rename', {})).rejects.toThrow(/Unexpected response.*200/)
  expect(fetch).toHaveBeenCalledOnce()
  expect(controller.revalidateAfterAction).not.toHaveBeenCalled()
  expect(controller.navigate).not.toHaveBeenCalled()
})

test.each([Response.json({ data: 'Saved' }), new Response(null, { status: 204 })])(
  'a successful native $status answer schedules revalidation and rejects immediately',
  async (response) => {
    response.headers.set('X-Waypoint-Action-Result', 'native')
    const fetch = answer(response)
    const { controller } = controllerOn('/projects/alpha')

    await expect(callAction(controller, actions, 'rename', {})).rejects.toThrow(`with status ${response.status}`)
    expect(controller.revalidateAfterAction).toHaveBeenCalledOnce()
    expect(controller.navigate).not.toHaveBeenCalled()
    expect(fetch).toHaveBeenCalledOnce()
  },
)

test('a success refreshes the page once its status arrives, even if its body never does', async () => {
  const body = new TransformStream<Uint8Array, Uint8Array>()
  answer(new Response(body.readable, { headers: successHeaders }))
  const { controller } = controllerOn('/projects/alpha')

  const calling = callAction(controller, actions, 'rename', { name: 'Apollo' })
  await vi.waitFor(() => expect(controller.revalidateAfterAction).toHaveBeenCalledOnce())

  await body.writable.abort(new TypeError('network error'))
  await expect(calling).rejects.toThrow()
  expect(controller.revalidateAfterAction).toHaveBeenCalledOnce()
})

test('aborting after a success arrives resolves with it while the page refreshes', async () => {
  answer(Response.json({ data: { name: 'Apollo' } }, { headers: successHeaders }))
  const { controller } = controllerOn('/projects/alpha')
  const unmounted = new AbortController()

  const calling = callAction(controller, actions, 'rename', { name: 'Apollo' }, { signal: unmounted.signal })
  expect(await settledYet(calling)).toBe('waiting')

  unmounted.abort()
  expect(await calling).toEqual({ status: 'success', data: { name: 'Apollo' } })
})

describe('a success whose action declines the refresh', () => {
  test('resolves as soon as its answer arrives and leaves the page alone', async () => {
    answer(successWithPolicy({ text: 'Saved' }))
    const { controller } = controllerOn('/projects/alpha')

    // The test never refreshes the page, and the result still arrives.
    expect(await callAction(controller, actions, 'note', { text: 'Saved' })).toEqual({
      status: 'success',
      data: { text: 'Saved' },
    })
    expect(controller.revalidateAfterAction).not.toHaveBeenCalled()
    expect(controller.revalidate).not.toHaveBeenCalled()
    expect(controller.navigate).not.toHaveBeenCalled()
  })

  test('rejects and refreshes the page after all if its body never arrives', async () => {
    const body = new TransformStream<Uint8Array, Uint8Array>()
    const headers = { ...successHeaders, 'X-Waypoint-Action-Revalidate': 'none' }
    answer(new Response(body.readable, { headers }))
    const { controller } = controllerOn('/projects/alpha')

    const calling = callAction(controller, actions, 'note', { text: 'Saved' })
    await settledYet(calling)
    expect(controller.revalidateAfterAction).not.toHaveBeenCalled()

    // The action ran, but the page can't show a result it didn't get.
    await body.writable.abort(new TypeError('network error'))
    await expect(calling).rejects.toThrow('network error')
    expect(controller.revalidateAfterAction).toHaveBeenCalledOnce()
  })

  test('rejects and refreshes the page after all if its body isn’t JSON', async () => {
    const headers = { ...successHeaders, 'X-Waypoint-Action-Revalidate': 'none' }
    answer(new Response('{"data":', { headers }))
    const { controller } = controllerOn('/projects/alpha')

    await expect(callAction(controller, actions, 'note', { text: 'Saved' })).rejects.toThrow(SyntaxError)
    expect(controller.revalidateAfterAction).toHaveBeenCalledOnce()
  })

  test('refreshes the page only once when it already refreshes and its body never arrives', async () => {
    const response = deferred<Response>()
    vi.stubGlobal('fetch', () => response.promise)
    const browser = controllerOn('/projects/alpha')
    const body = new TransformStream<Uint8Array, Uint8Array>()

    const calling = callAction(browser.controller, actions, 'note', { text: 'Saved' })
    browser.startNavigation('/projects/beta')
    const headers = { ...successHeaders, 'X-Waypoint-Action-Revalidate': 'none' }
    response.resolve(new Response(body.readable, { headers }))
    await vi.waitFor(() => expect(browser.controller.revalidateAfterAction).toHaveBeenCalledOnce())

    await body.writable.abort(new TypeError('network error'))
    await expect(calling).rejects.toThrow('network error')
    expect(browser.controller.revalidateAfterAction).toHaveBeenCalledOnce()
  })

  test.each(['', 'page', 'NONE', 'none, page'])(
    'refreshes the page when the answer names a policy this browser doesn’t know: "%s"',
    async (policy) => {
      answer(successWithPolicy({ text: 'Saved' }, policy))
      const browser = controllerOn('/projects/alpha')

      const calling = callAction(browser.controller, actions, 'note', { text: 'Saved' })
      expect(await settledYet(calling)).toBe('waiting')
      expect(browser.controller.revalidateAfterAction).toHaveBeenCalledOnce()

      browser.refreshed()
      expect((await calling).status).toBe('success')
    },
  )

  test.each([
    ['a navigation started', (browser: ReturnType<typeof controllerOn>) => browser.startNavigation('/projects/beta')],
    ['a refresh started', (browser: ReturnType<typeof controllerOn>) => browser.startRefresh()],
    ['the user moved to another page', (browser: ReturnType<typeof controllerOn>) => browser.moveTo('/projects/beta')],
  ])('still refreshes the page when %s before it answered', async (_case, leave) => {
    const response = deferred<Response>()
    vi.stubGlobal('fetch', () => response.promise)
    const browser = controllerOn('/projects/alpha')

    const calling = callAction(browser.controller, actions, 'note', { text: 'Saved' })
    leave(browser)
    response.resolve(successWithPolicy({ text: 'Saved' }))

    expect(await settledYet(calling)).toBe('waiting')
    expect(browser.controller.revalidateAfterAction).toHaveBeenCalledOnce()

    browser.refreshed()
    expect((await calling).status).toBe('success')
  })

  test('can’t keep a redirect from refreshing the page', async () => {
    answer(
      new Response(null, {
        status: 204,
        headers: { 'X-Waypoint-Redirect': '/sign-in', 'X-Waypoint-Action-Revalidate': 'none' },
      }),
    )
    const { controller } = controllerOn('/projects/alpha')

    expect(await callAction(controller, actions, 'note', { text: 'Saved' })).toEqual({
      status: 'redirect',
      location: '/sign-in',
    })
    expect(controller.revalidateAfterAction).toHaveBeenCalledOnce()
    expect(controller.navigate).toHaveBeenCalledWith('/sign-in', false)
  })

  test.each([
    [
      'validation issues',
      Response.json({ issues: [{ message: 'Enter a note.' }] }, { status: 422, headers: invalidHeaders }),
      'invalid',
    ],
    ['a denial', new Response('Forbidden', { status: 403 }), 'failed'],
  ])('answers %s as any action does', async (_case, response, status) => {
    response.headers.set('X-Waypoint-Action-Revalidate', 'none')
    answer(response)
    const { controller } = controllerOn('/projects/alpha')

    expect((await callAction(controller, actions, 'note', { text: '' })).status).toBe(status)
    expect(controller.revalidateAfterAction).not.toHaveBeenCalled()
  })
})

describe('a redirect', () => {
  test('navigates from the page that called the action without waiting for the page to show the change', async () => {
    answer(redirectTo('/sign-in?next=%2Fprojects%2Falpha'))
    const { controller } = controllerOn('/projects/alpha')

    // The test never refreshes the page, and the result still arrives.
    const result = await callAction(controller, actions, 'rename', { name: 'Apollo' })

    expect(result).toEqual({ status: 'redirect', location: '/sign-in?next=%2Fprojects%2Falpha' })
    expect(controller.navigate).toHaveBeenCalledWith('/sign-in?next=%2Fprojects%2Falpha', false)

    // The answer counts before the navigation starts, so the navigation's commit shows the change.
    expect(controller.revalidateAfterAction).toHaveBeenCalledOnce()
    expect(controller.revalidateAfterAction.mock.invocationCallOrder[0]).toBeLessThan(
      controller.navigate.mock.invocationCallOrder[0]!,
    )
  })

  test('leaves a page the user reached while the action ran', async () => {
    const response = deferred<Response>()
    vi.stubGlobal('fetch', () => response.promise)
    const browser = controllerOn('/projects/alpha')

    const calling = callAction(browser.controller, actions, 'rename', { name: 'Apollo' })
    browser.moveTo('/projects/beta')
    response.resolve(redirectTo('/sign-in'))

    // The result doesn't wait for the page that stays to refresh.
    expect((await calling).status).toBe('redirect')
    expect(browser.controller.navigate).not.toHaveBeenCalled()
    expect(browser.controller.revalidateAfterAction).toHaveBeenCalledOnce()
  })

  test('leaves a later visit to the same page', async () => {
    const response = deferred<Response>()
    vi.stubGlobal('fetch', () => response.promise)
    const browser = controllerOn('/projects/alpha')

    const calling = callAction(browser.controller, actions, 'rename', { name: 'Apollo' })
    browser.moveTo('/projects/beta')
    browser.moveTo('/projects/alpha')
    response.resolve(redirectTo('/sign-in'))

    expect((await calling).status).toBe('redirect')
    expect(browser.controller.navigate).not.toHaveBeenCalled()
  })

  test('leaves a navigation that started while the action ran', async () => {
    answer(redirectTo('/sign-in'))
    const browser = controllerOn('/projects/alpha')
    browser.startNavigation('/projects/beta')

    await callAction(browser.controller, actions, 'rename', { name: 'Apollo' })

    expect(browser.controller.navigate).not.toHaveBeenCalled()
    expect(browser.controller.revalidateAfterAction).toHaveBeenCalledOnce()
  })

  test('is still followed when a refresh started while the action ran', async () => {
    const response = deferred<Response>()
    vi.stubGlobal('fetch', () => response.promise)
    const browser = controllerOn('/projects/alpha')

    const calling = callAction(browser.controller, actions, 'rename', { name: 'Apollo' })
    browser.startRefresh()
    response.resolve(redirectTo('/sign-in'))

    // A refresh keeps the page that called the action, so the redirect still decides where the user goes.
    expect((await calling).status).toBe('redirect')
    expect(browser.controller.navigate).toHaveBeenCalledWith('/sign-in', false)
  })

  test('to a script address is never followed', async () => {
    answer(redirectTo('javascript:alert(document.cookie)'))
    const { controller } = controllerOn('/projects/alpha')

    await expect(callAction(controller, actions, 'rename', { name: 'Apollo' })).rejects.toThrow(/Unexpected response/)
    expect(controller.navigate).not.toHaveBeenCalled()
  })
})

test('a network failure rejects once, with no retry and no refresh', async () => {
  const fetch = vi.fn(async () => {
    throw new TypeError('Failed to fetch')
  })
  vi.stubGlobal('fetch', fetch)
  const { controller } = controllerOn('/projects/alpha')

  await expect(callAction(controller, actions, 'rename', { name: 'Apollo' })).rejects.toThrow('Failed to fetch')
  expect(fetch).toHaveBeenCalledOnce()

  // The handler may still be running, so a refresh could read the data from before its change.
  expect(controller.revalidateAfterAction).not.toHaveBeenCalled()
})
