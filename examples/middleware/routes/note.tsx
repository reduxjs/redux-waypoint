import type { LoaderArgs, RequestMiddleware, RouteProps } from '@reduxjs/waypoint'

import type { Note } from '../notebook.server'

import { createContextKey } from '@reduxjs/waypoint'
import { z } from 'zod'

import { findNote } from '../notebook.server'
import { signedInUser } from '../session'

type Module = typeof import('./note')

export const params = z.object({ noteId: z.string() })

/** The note this request may read. The middleware sets it after checking the owner, and the loader reads it. */
const ownNote = createContextKey<Note>('own note')

/**
 * The notebook's middleware has already run, so someone is signed in. This one checks that the note is theirs and
 * answers 403 when it isn't, before the loader runs.
 */
const requireOwner: RequestMiddleware<Module> = ({ params, context }) => {
  const note = findNote(params.noteId)
  if (!note) return new Response('There is no such note.', { status: 404 })

  if (note.ownerId !== context.get(signedInUser).id) {
    return new Response('This note belongs to someone else.', { status: 403 })
  }

  context.set(ownNote, note)
}

export const middleware: RequestMiddleware<Module>[] = [requireOwner]

export function loader({ context }: LoaderArgs<Module>) {
  const { title, body } = context.get(ownNote)
  return { title, body }
}

export default function NotePage({ data }: RouteProps<Module>) {
  return (
    <article>
      <h3>{data.title}</h3>
      <p>{data.body}</p>
    </article>
  )
}
