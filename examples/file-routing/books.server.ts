/**
 * The catalog lives in this server's memory. A real application would read it from a database. The `.server` suffix
 * keeps this module out of the browser.
 */
export type Genre = 'fiction' | 'history' | 'science'

export type Book = { id: string; title: string; author: string; year: number; genre: Genre; summary: string }

const books: Book[] = [
  {
    id: 'dune',
    title: 'Dune',
    author: 'Frank Herbert',
    year: 1965,
    genre: 'fiction',
    summary: 'A young heir is caught up in the struggle for a desert planet and the spice only it produces.',
  },
  {
    id: 'the-left-hand-of-darkness',
    title: 'The Left Hand of Darkness',
    author: 'Ursula K. Le Guin',
    year: 1969,
    genre: 'fiction',
    summary: 'An envoy tries to persuade a wintry world whose people have no fixed sex to join an interstellar union.',
  },
  {
    id: 'spqr',
    title: 'SPQR',
    author: 'Mary Beard',
    year: 2015,
    genre: 'history',
    summary: 'A history of ancient Rome from its founding myths to the citizenship edict of 212 CE.',
  },
  {
    id: 'the-guns-of-august',
    title: 'The Guns of August',
    author: 'Barbara W. Tuchman',
    year: 1962,
    genre: 'history',
    summary: 'The first month of the First World War, and the decisions that shaped the four years after it.',
  },
  {
    id: 'a-brief-history-of-time',
    title: 'A Brief History of Time',
    author: 'Stephen Hawking',
    year: 1988,
    genre: 'science',
    summary: 'Black holes, the big bang and the nature of time, explained for readers without the mathematics.',
  },
  {
    id: 'the-selfish-gene',
    title: 'The Selfish Gene',
    author: 'Richard Dawkins',
    year: 1976,
    genre: 'science',
    summary: 'Evolution seen from the point of view of the gene rather than the individual or the species.',
  },
]

export function listBooks(genre: Genre | 'all', sort: 'title' | 'year'): Book[] {
  const matching = genre === 'all' ? books : books.filter((book) => book.genre === genre)
  const sorted = structuredClone(matching)

  return sorted.sort((a, b) => (sort === 'year' ? a.year - b.year : a.title.localeCompare(b.title)))
}

export function findBook(id: string): Book | null {
  const book = books.find((book) => book.id === id)
  return book ? structuredClone(book) : null
}
