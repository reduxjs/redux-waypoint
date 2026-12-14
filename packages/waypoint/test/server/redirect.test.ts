import { expect, test } from 'vitest'

import { action, createCookie, defineRoutes, index, layout, redirect, response } from '../../src'
import { actionFieldName } from '../../src/actions/form-fields'
import { actionHeader, actionIdentity, redirectHeader } from '../../src/actions/protocol'
import { actionOwnerId } from '../../src/server/actions'
import { createDocumentHandler } from '../fixtures/document'

test.each(['return', 'throw'])('a loader can %s a redirect with the cookies from its ancestors', async (mode) => {
  const handle = createDocumentHandler(defineRoutes([layout('shell', [index('home')])]), {
    shell: {
      loader: () => response({}, { headers: { 'Set-Cookie': 'theme=dark' } }),
      default: () => null,
    },
    home: {
      loader() {
        const answer = redirect('/projects/:id', {
          params: { id: '42' },
          status: 307,
          headers: { 'Set-Cookie': 'a=1' },
        })
        if (mode === 'throw') throw answer
        return answer
      },
      default: () => null,
    },
  })

  const answer = await handle(new Request('https://example.com/'))

  expect(answer.status).toBe(307)
  expect(answer.headers.get('Location')).toBe('/projects/42')
  expect(answer.headers.getSetCookie()).toEqual(['theme=dark', 'a=1'])
  expect(answer.body).toBeNull()
})

test('a thrown action redirect follows the existing form and fetch response rules', async () => {
  const routes = defineRoutes([index('home')])
  const identity = actionIdentity(await actionOwnerId(routes, routes[0]!), 'leave')
  const handle = createDocumentHandler(routes, {
    home: {
      actions: {
        leave: action({
          handler() {
            const answer = redirect('/sign-in', { status: 308 })
            createCookie('session').clear(answer.headers)
            createCookie('notice').set(answer.headers, 'Signed out')
            throw answer
          },
        }),
      },
      default: () => null,
    },
  })

  const cookies = [
    'session=; Max-Age=0; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax',
    'notice=Signed%20out; Path=/; HttpOnly; SameSite=Lax',
  ]

  const origin = 'https://example.com'
  const form = await handle(
    new Request(origin, {
      method: 'POST',
      headers: { Origin: origin },
      body: new URLSearchParams({ [actionFieldName(identity)]: '' }),
    }),
  )
  expect(form.status).toBe(303)
  expect(form.headers.get('Location')).toBe('/sign-in')
  expect(form.headers.getSetCookie()).toEqual(cookies)

  const fetched = await handle(
    new Request(origin, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json', [actionHeader]: identity },
    }),
  )
  expect(fetched.status).toBe(204)
  expect(fetched.headers.has('Location')).toBe(false)
  expect(fetched.headers.get(redirectHeader)).toBe('/sign-in')
  expect(fetched.headers.getSetCookie()).toEqual(cookies)
})
