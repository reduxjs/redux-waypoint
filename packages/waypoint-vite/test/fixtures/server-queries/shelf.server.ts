import type { Book, Shelf } from './library-api'

/** Only the RSC build may have this text. The tests look for it in each build's output and in each answer. */
const connection = 'postgres://library:hunter2@db.internal/server-query-implementation-only'

const titles = new Map([
  ['alpha', 'Alpha'],
  ['beta', 'Beta'],
  ['gamma', 'Gamma'],
])

/** What each reader has looked up and borrowed, for as long as the server runs. */
const lookups = new Map<string, number>()
const loans = new Set<string>()

/** Open a reader's shelf. A real application would query a database as that reader here. */
export function shelfFor(reader: string): Shelf {
  return {
    async find(id): Promise<Book | undefined> {
      if (id === 'broken') throw new Error(`Unable to connect to ${connection}`)

      const title = titles.get(id)
      if (!title) return undefined

      const loan = `${reader}:${id}`
      const count = (lookups.get(loan) ?? 0) + 1
      lookups.set(loan, count)

      return { id, title, reader, lookups: count, borrowed: loans.has(loan) }
    },
    async borrow(id) {
      loans.add(`${reader}:${id}`)
    },
  }
}
