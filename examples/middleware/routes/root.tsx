import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { action, Form, Link } from '@reduxjs/waypoint'
import { z } from 'zod'

import { currentUser, sessionCookie } from '../session'

type Module = typeof import('./root')

const styles = `
  body { font-family: system-ui, sans-serif; max-width: 36rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
  header { display: flex; gap: 1rem; align-items: baseline; justify-content: space-between; }
  header form { display: inline; }
  ul { padding-left: 1.25rem; }
  article { border-top: 1px solid #ddd; margin-top: 1rem; }
`

/** Every page shows who is signed in. The application middleware put the user in the request context. */
export function loader({ context }: LoaderArgs<Module>) {
  return { userName: context.get(currentUser)?.name ?? null }
}

export const actions = {
  signOut: action({
    // The sign-out form sends no fields.
    input: z.looseObject({}),
    handler() {
      // Clear the demo cookie and go home. Waypoint keeps the Set-Cookie header on the redirect.
      throw new Response(null, {
        status: 303,
        headers: { Location: '/', 'Set-Cookie': `${sessionCookie}=; Max-Age=0; HttpOnly; SameSite=Lax; Path=/` },
      })
    },
  }),
}

export default function Root({ data, actions, children }: RouteProps<Module>) {
  return (
    <>
      <title>Notebook · Redux Waypoint</title>
      <link rel="icon" href="data:," />
      <style>{styles}</style>
      <header>
        <h1>
          <Link to="/">Notebook</Link>
        </h1>
        {data.userName ? (
          <Form action={actions.signOut}>
            Signed in as {data.userName} <button>Sign out</button>
          </Form>
        ) : (
          <Link to="/sign-in">Sign in</Link>
        )}
      </header>
      <main>{children}</main>
    </>
  )
}
