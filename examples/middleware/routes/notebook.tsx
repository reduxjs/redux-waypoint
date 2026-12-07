import type { LoaderArgs, RequestMiddleware, RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

import { listNotes } from '../notebook.server'
import { currentUser, signedInUser } from '../session'

type Module = typeof import('./notebook')

/**
 * Route middleware runs for this layout and every page inside it, before any of their loaders. A visitor goes to the
 * sign-in page, which returns here afterward.
 */
const requireUser: RequestMiddleware = ({ request, context }) => {
  const user = context.get(currentUser)

  if (!user) {
    const { pathname, search } = new URL(request.url)
    const signIn = new URL('/sign-in', request.url)
    signIn.searchParams.set('next', pathname + search)

    return Response.redirect(signIn, 303)
  }

  context.set(signedInUser, user)
}

export const middleware: RequestMiddleware[] = [requireUser]

export function loader({ context }: LoaderArgs<Module>) {
  const user = context.get(signedInUser)
  return { owner: user.name, notes: listNotes(user.id) }
}

export default function Notebook({ data, children }: RouteProps<Module>) {
  return (
    <>
      <h2>{data.owner}'s notes</h2>
      <ul>
        {data.notes.map((note) => (
          <li key={note.id}>
            <Link to="/notes/:noteId" params={{ noteId: note.id }}>
              {note.title}
            </Link>
          </li>
        ))}
      </ul>
      {children}
    </>
  )
}
