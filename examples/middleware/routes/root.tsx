import type { ActionArgs, LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { action, Form, Link, redirect } from '@reduxjs/waypoint'

import { signedInUsers } from '../notebook.server'
import { currentUser, sessionCookie } from '../session'

type Module = typeof import('./root')

const styles = `
  body { font-family: system-ui, sans-serif; max-width: 36rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
  header { display: flex; gap: 1rem; align-items: baseline; justify-content: space-between; }
  header form { display: inline; }
  ul { padding-left: 1.25rem; }
  article { border-top: 1px solid #ddd; margin-top: 1rem; }
`

export function loader({ context }: LoaderArgs) {
  return { userName: context.get(currentUser)?.name ?? null }
}

export const actions = {
  signOut: action({
    handler(_input, { request }: ActionArgs) {
      const id = sessionCookie.get(request)
      if (id) signedInUsers.delete(id)

      const home = redirect('/')
      sessionCookie.clear(home.headers)
      throw home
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
