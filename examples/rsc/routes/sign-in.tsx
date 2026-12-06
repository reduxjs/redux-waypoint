import type { LoaderArgs, RequestMiddleware, RouteProps } from '@reduxjs/waypoint'

import { currentUser, demoUsers, sessionCookie } from '../session'

type Module = typeof import('./sign-in')

/** Return only to a page on this site, so a crafted sign-in link can't send the visitor elsewhere. */
function returnAddress(request: Request, next: string | undefined) {
  const fallback = new URL('/sign-in', request.url)
  // Resolve against the site, not this request, so an empty or fragment-only `next` can't redirect back here forever.
  const target = next ? URL.parse(next, fallback.href) : null

  return target?.origin === fallback.origin ? target : fallback
}

/** `?as=<id>` signs in as that demo user, and an empty or unknown ID signs out. */
const switchUser: RequestMiddleware<Module> = ({ request, search }) => {
  if (typeof search.as !== 'string') return

  // Demo only: a GET link signs in without a password so the demo can switch users in one click. A real application
  // checks credentials from a POST request and sets a signed session cookie.
  const user = demoUsers.find((demoUser) => demoUser.id === search.as)
  const cookie = user ? `${sessionCookie}=${user.id}` : `${sessionCookie}=; Max-Age=0`
  const next = typeof search.next === 'string' ? search.next : undefined

  return new Response(null, {
    status: 303,
    headers: {
      Location: returnAddress(request, next).href,
      'Set-Cookie': `${cookie}; HttpOnly; SameSite=Lax; Path=/`,
    },
  })
}

export const middleware: RequestMiddleware<Module>[] = [switchUser]

export function loader({ context }: LoaderArgs<Module>) {
  return { userName: context.get(currentUser)?.name ?? null }
}

export default function SignIn({ data, search }: RouteProps<Module>) {
  // Pass along the page that sent the visitor here, so signing in returns to it.
  const next = typeof search.next === 'string' ? search.next : undefined
  const signInAs = (id: string) => `/sign-in?${new URLSearchParams(next ? { as: id, next } : { as: id })}`

  return (
    <section aria-label="Sign in">
      <h2>Sign in</h2>
      <p>This demo signs in with a link and no password.</p>
      <p id="session">{data.userName ? `Signed in as ${data.userName}` : 'Not signed in'}</p>
      <ul>
        {demoUsers.map((user) => (
          <li key={user.id}>
            <a href={signInAs(user.id)}>{user.name}</a> can see the members of {user.projects.join(' and ')}
          </li>
        ))}
      </ul>
      {data.userName && <a href="/sign-in?as=">Sign out</a>}
    </section>
  )
}
