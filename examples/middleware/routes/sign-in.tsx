import type { ActionArgs, LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { action, Form } from '@reduxjs/waypoint'
import { z } from 'zod'

import { findUser, listUsers } from '../notebook.server'
import { currentUser, signedInCookie } from '../session'

type Module = typeof import('./sign-in')

/** `next` is the page that sent the visitor here, so signing in can return to it. */
export const search = z.object({ next: z.string().optional() })

/** Return only to a page on this site, so a crafted sign-in link can't send the visitor somewhere else. */
function returnAddress(request: Request, next: string | undefined) {
  const site = new URL('/', request.url)
  // An absolute URL or a `//host` path resolves to another origin, which falls back to the notebook.
  const target = next ? URL.parse(next, site.href) : null

  return target?.origin === site.origin ? target.href : new URL('/notes', site).href
}

/** The loader can answer with a redirect in place of the page, so the response waits for it. */
export const loaderResponse = 'blocking'

/** Someone who is already signed in has nothing to do here, so the loader sends them on. */
export function loader({ request, search, context }: LoaderArgs<Module>) {
  if (context.get(currentUser)) return Response.redirect(returnAddress(request, search.next), 303)

  return { users: listUsers() }
}

export const actions = {
  signIn: action({
    // The submit button that sends the form names the user.
    input: z.object({ user: z.string() }),
    handler(input, { request, search }: ActionArgs<Module>) {
      const user = findUser(input.user)
      if (!user) throw new Response('There is no such demo user.', { status: 400 })

      // DEMO ONLY: anyone can sign in as anyone, and the cookie holds the user's ID in plain text. A real application
      // checks credentials here and sets a signed session cookie.
      throw new Response(null, {
        status: 303,
        headers: {
          Location: returnAddress(request, search.next),
          'Set-Cookie': signedInCookie(user.id),
        },
      })
    },
  }),
}

export default function SignIn({ data, actions }: RouteProps<Module>) {
  return (
    <>
      <h2>Sign in</h2>
      <p>This demo has no passwords. Choose who you are:</p>
      <Form action={actions.signIn}>
        {data.users.map((user) => (
          <button key={user.id} name="user" value={user.id}>
            Sign in as {user.name}
          </button>
        ))}
      </Form>
    </>
  )
}
