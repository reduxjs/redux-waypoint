import type { NavigationController, NavigationState } from '@reduxjs/waypoint/internal/navigation'

import { idleNavigation } from '@reduxjs/waypoint/internal/navigation'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { deferred } from '../../waypoint/test/helpers/async'
import { callAction } from '../src/runtime/route-actions'

const owner = '0123456789abcdef0123456789abcdef'
const actions = { owner, names: ['rename'], url: '/projects/alpha' }

/** A controller showing one visit to `page`. The page only describes the visit, since visits don't compare URLs. */
function controllerOn(page: string) {
  let current = { page }
  let navigation: NavigationState = idleNavigation

  const controller = {
    revalidate: vi.fn(async () => {}),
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
  }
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

test('posts the input as JSON to the page and refreshes it before resolving a success', async () => {
  const fetch = answer(Response.json({ data: { name: 'Apollo' } }))
  const { controller } = controllerOn('/projects/alpha')

  const result = await callAction(controller, actions, 'rename', { name: 'Apollo' })

  expect(result).toEqual({ status: 'success', data: { name: 'Apollo' } })
  expect(controller.revalidate).toHaveBeenCalledOnce()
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
  expect(controller.revalidate).not.toHaveBeenCalled()
})

describe('a redirect', () => {
  test('navigates from the page that called the action', async () => {
    answer(redirectTo('/sign-in?next=%2Fprojects%2Falpha'))
    const { controller } = controllerOn('/projects/alpha')

    const result = await callAction(controller, actions, 'rename', { name: 'Apollo' })

    expect(result).toEqual({ status: 'redirect', location: '/sign-in?next=%2Fprojects%2Falpha' })
    expect(controller.navigate).toHaveBeenCalledWith('/sign-in?next=%2Fprojects%2Falpha', false)
  })

  test('leaves a page the user reached while the action ran', async () => {
    const response = deferred<Response>()
    vi.stubGlobal('fetch', () => response.promise)
    const browser = controllerOn('/projects/alpha')

    const calling = callAction(browser.controller, actions, 'rename', { name: 'Apollo' })
    browser.moveTo('/projects/beta')
    response.resolve(redirectTo('/sign-in'))

    expect((await calling).status).toBe('redirect')
    expect(browser.controller.navigate).not.toHaveBeenCalled()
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
  })

  test('to a script address is never followed', async () => {
    answer(redirectTo('javascript:alert(document.cookie)'))
    const { controller } = controllerOn('/projects/alpha')

    await expect(callAction(controller, actions, 'rename', { name: 'Apollo' })).rejects.toThrow(/Unexpected response/)
    expect(controller.navigate).not.toHaveBeenCalled()
  })
})

test('a network failure rejects once, with no retry', async () => {
  const fetch = vi.fn(async () => {
    throw new TypeError('Failed to fetch')
  })
  vi.stubGlobal('fetch', fetch)
  const { controller } = controllerOn('/projects/alpha')

  await expect(callAction(controller, actions, 'rename', { name: 'Apollo' })).rejects.toThrow('Failed to fetch')
  expect(fetch).toHaveBeenCalledOnce()
  expect(controller.revalidate).not.toHaveBeenCalled()
})
