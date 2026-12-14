import type { User } from './session'

/**
 * The users and their notes live in this server's memory. A real application would use a database here. The
 * `.server` suffix keeps this module out of the browser.
 */
export type Note = { id: string; ownerId: string; title: string; body: string }

// Demo only. This process loses its entries on restart and only removes them on explicit sign-out.
export const signedInUsers = new Map<string, User>()

const users: User[] = [
  { id: 'ada', name: 'Ada' },
  { id: 'grace', name: 'Grace' },
]

const notes: Note[] = [
  { id: '1', ownerId: 'ada', title: 'Engine ideas', body: 'The engine could weave algebraic patterns.' },
  { id: '2', ownerId: 'ada', title: 'Letters to send', body: 'Reply to Charles about the notes on the engine.' },
  { id: '3', ownerId: 'grace', title: 'Bug report', body: 'Found a moth in relay 70. Taped it into the logbook.' },
  { id: '4', ownerId: 'grace', title: 'Compiler plan', body: 'Programs should read like English.' },
]

export function listUsers(): User[] {
  return structuredClone(users)
}

export function findUser(id: string | undefined): User | null {
  const user = users.find((user) => user.id === id)
  return user ? structuredClone(user) : null
}

/** The titles of one user's notes, for the notebook's list. */
export function listNotes(ownerId: string) {
  return notes.filter((note) => note.ownerId === ownerId).map(({ id, title }) => ({ id, title }))
}

export function findNote(id: string): Note | null {
  const note = notes.find((note) => note.id === id)
  return note ? structuredClone(note) : null
}
