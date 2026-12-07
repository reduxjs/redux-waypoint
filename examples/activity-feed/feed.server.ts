/**
 * The activity feed lives in this server's memory, so it resets when the server restarts. A real application would
 * read and write a database here.
 */
export type Activity = { id: number; authorId: string; text: string }

export type Author = { id: string; name: string }

export type ActivityPage = { items: Activity[]; hasMore: boolean }

const pageSize = 5

const authors: Author[] = [
  { id: 'ada', name: 'Ada Lovelace' },
  { id: 'grace', name: 'Grace Hopper' },
  { id: 'alan', name: 'Alan Turing' },
  { id: 'you', name: 'You' },
]

const updates = [
  'Opened the project.',
  'Sketched the first milestone.',
  'Reviewed the plan with the team.',
  'Fixed a typo in the README.',
  'Added a test for the parser.',
  'Merged the parser changes.',
  'Wrote up the release notes.',
  'Tagged the first release.',
  'Triaged new issues.',
  'Paired on the slow query.',
  'Shipped the faster query.',
  'Planned the next milestone.',
]

/** Each project starts with the same dozen updates, newest last, from a rotating set of authors. */
const feeds = new Map<string, Activity[]>(
  ['atlas', 'beacon'].map((projectId) => [
    projectId,
    updates.map((text, index) => ({ id: index + 1, authorId: authors[index % 3]!.id, text })),
  ]),
)

export function hasProject(projectId: string) {
  return feeds.has(projectId)
}

/** Read one page of a project's activity, newest first. Page 0 has the latest updates. */
export function readActivityPage(projectId: string, page: number): ActivityPage | undefined {
  const feed = feeds.get(projectId)
  if (!feed) return undefined

  const newestFirst = [...feed].reverse()
  const start = page * pageSize

  return { items: newestFirst.slice(start, start + pageSize), hasMore: start + pageSize < newestFirst.length }
}

/** Look up several authors in one call, so a page of activity needs one request for all of its authors. */
export function readAuthors(ids: readonly string[]) {
  return authors.filter((author) => ids.includes(author.id))
}

export function postActivity(projectId: string, text: string) {
  const feed = feeds.get(projectId)
  if (!feed) throw new Error(`Unknown project ${projectId}`)

  feed.push({ id: feed.length + 1, authorId: 'you', text })
}
