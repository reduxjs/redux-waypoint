import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

/**
 * `routes/books/layout.tsx` wraps every page under `/books`: the list and each book's page. It stays mounted while
 * the visitor moves between them, so only the page inside it changes.
 */
export default function BooksLayout({ children }: RouteProps<typeof import('./layout')>) {
  return (
    <section>
      <h1>Catalog</h1>
      <nav aria-label="Genres">
        <Link to="/books">All books</Link>
        <Link to="/books" search={{ genre: 'fiction' }}>
          Fiction
        </Link>
        <Link to="/books" search={{ genre: 'history' }}>
          History
        </Link>
        <Link to="/books" search={{ genre: 'science' }}>
          Science
        </Link>
      </nav>
      {children}
    </section>
  )
}
