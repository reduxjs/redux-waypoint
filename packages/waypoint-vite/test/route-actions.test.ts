import type { NavigationController, NavigationState } from '@reduxjs/waypoint/internal/navigation'

import { idleNavigation } from '@reduxjs/waypoint/internal/navigation'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { deferred } from '../../waypoint/test/helpers/async'
import { callAction } from '../src/runtime/route-actions'

const owner = '0123456789abcdef0123456789abcdef'
const actions = { owner, names: ['rename'], url: '/projects/alpha' }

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

function redirectTo(location: string) {
  return new Response(null, { status: 204, headers: { 'X-Waypoint-Redirect': location } })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

test('posts the input as JSON to the page and resolves a success once the page shows its change', async () => {
  const fetch = answer(Response.json({ data: { name: 'Apollo' } }))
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
  ['schema issues', Response.json({ issues: [{ message: 'Enter a name.' }] }, { status: 422 }), 'invalid'],
  ['a 422 that Waypoint didn’t send', new Response('Unprocessable', { status: 422 }), 'failed'],
  ['a denial', new Response('Forbidden', { status: 403 }), 'failed'],
])('answers %s without refreshing the page', async (_case, response, status) => {
  answer(response)
  const { controller } = controllerOn('/projects/alpha')

  const result = await callAction(controller, actions, 'rename', { name: '' })

  expect(result.status).toBe(status)
  expect(controller.revalidateAfterAction).not.toHaveBeenCalled()
})

test('a success refreshes the page once its status arrives, even if its body never does', async () => {
  const body = new TransformStream<Uint8Array, Uint8Array>()
  answer(new Response(body.readable, { headers: { 'Content-Type': 'application/json' } }))
  const { controller } = controllerOn('/projects/alpha')

  const calling = callAction(controller, actions, 'rename', { name: 'Apollo' })
  await vi.waitFor(() => expect(controller.revalidateAfterAction).toHaveBeenCalledOnce())

  await body.writable.abort(new TypeError('network error'))
  await expect(calling).rejects.toThrow()
})

test('aborting after a success arrives resolves with it while the page refreshes', async () => {
  answer(Response.json({ data: { name: 'Apollo' } }))
  const { controller } = controllerOn('/projects/alpha')
  const unmounted = new AbortController()

  const calling = callAction(controller, actions, 'rename', { name: 'Apollo' }, { signal: unmounted.signal })
  expect(await settledYet(calling)).toBe('waiting')

  unmounted.abort()
  expect(await calling).toEqual({ status: 'success', data: { name: 'Apollo' } })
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
