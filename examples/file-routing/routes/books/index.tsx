import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { Link, response } from '@reduxjs/waypoint'
import { z } from 'zod'

import { listBooks } from '../../books.server'

type Module = typeof import('./index')

/**
 * `routes/books/index.tsx` renders at `/books`. This schema validates its query string before the loader runs, and
 * fills in the defaults, so `/books` means `/books?genre=all&sort=title`. A query it rejects, such as `?sort=price`,
 * answers 400 Bad Request.
 */
export const search = z.object({
  genre: z.enum(['all', 'fiction', 'history', 'science']).default('all'),
  sort: z.enum(['title', 'year']).default('title'),
})

/** The loader sets the response's headers, so the response waits for it. */
export const loaderResponse = 'blocking'

/** Every visitor sees the same catalog, so a shared cache may keep the page for five minutes. */
export function loader({ search }: LoaderArgs<Module>) {
  return response(
    { books: listBooks(search.genre, search.sort) },
    { headers: { 'Cache-Control': 'public, max-age=300' } },
  )
}

export default function Books({ data, search }: RouteProps<Module>) {
  const otherSort = search.sort === 'year' ? 'title' : 'year'

  return (
    <>
      <p>
        Showing {search.genre === 'all' ? 'every genre' : search.genre}, sorted by {search.sort}.{' '}
        <Link to="/books" search={{ genre: search.genre, sort: otherSort }}>
          Sort by {otherSort}
        </Link>
      </p>
      <ul>
        {data.books.map((book) => (
          <li key={book.id}>
            <Link to="/books/:bookId" params={{ bookId: book.id }}>
              {book.title}
            </Link>{' '}
            ({book.year})
          </li>
        ))}
      </ul>
    </>
  )
}
