import { Link, redirect } from '@reduxjs/waypoint'

import { listNotes } from '../notebook.server'
import { currentUser, signedInUser } from '../session'

/**
 * Route middleware runs for this layout and every page inside it, before any of their loaders. A visitor goes to the
 * sign-in page, which returns here afterward.
 */
const requireUser: Route.Middleware = ({ request, context }) => {
  const user = context.get(currentUser)

  if (!user) {
    const { pathname, search } = new URL(request.url)
    return redirect('/sign-in', { search: { next: pathname + search } })
  }

  context.set(signedInUser, user)
}

export const middleware = [requireUser]

export function loader({ context }: Route.LoaderArgs) {
  const user = context.get(signedInUser)
  return { owner: user.name, notes: listNotes(user.id) }
}

export default function Notebook({ data, children }: Route.Props) {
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
