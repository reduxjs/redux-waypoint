import type { Note } from '../notebook.server'

import { createContextKey } from '@reduxjs/waypoint'

import { findNote } from '../notebook.server'
import { signedInUser } from '../session'

/** The note this request may read. The middleware sets it after checking the owner, and the loader reads it. */
const ownNote = createContextKey<Note>('own note')

/**
 * The notebook's middleware has already run, so someone is signed in. This one checks that the note is theirs and
 * answers 403 when it isn't, before the loader runs.
 */
const requireOwner: Route.Middleware = ({ params, context }) => {
  const note = params.noteId && findNote(params.noteId)
  if (!note) return new Response('There is no such note.', { status: 404 })

  if (note.ownerId !== context.get(signedInUser).id) {
    return new Response('This note belongs to someone else.', { status: 403 })
  }

  context.set(ownNote, note)
}

export const middleware = [requireOwner]

export function loader({ context }: Route.LoaderArgs) {
  const { title, body } = context.get(ownNote)
  return { title, body }
}

export default function NotePage({ data }: Route.Props) {
  return (
    <article>
      <h3>{data.title}</h3>
      <p>{data.body}</p>
    </article>
  )
}
