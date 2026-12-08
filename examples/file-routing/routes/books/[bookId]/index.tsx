import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { Link, response } from '@reduxjs/waypoint'
import { z } from 'zod'

import { findBook } from '../../../books.server'

type Module = typeof import('./index')

/**
 * `routes/books/[bookId]/index.tsx` renders at `/books/:bookId`. The `[bookId]` directory names the parameter, and
 * this schema validates it: a book ID is lowercase words joined by hyphens.
 */
export const params = z.object({ bookId: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/) })

/** The loader chooses the response's status, so the response waits for it. */
export const loaderResponse = 'blocking'

/** An unknown book still renders this page inside both layouts, with a 404 status for browsers and crawlers. */
export function loader({ params }: LoaderArgs<Module>) {
  const book = findBook(params.bookId)
  if (!book) return response({ book: null }, { status: 404 })

  return { book }
}

export default function Book({ data }: RouteProps<Module>) {
  if (!data.book) {
    return (
      <>
        <p>There's no book with that ID in the catalog.</p>
        <Link to="/books">Back to the catalog</Link>
      </>
    )
  }

  return (
    <article>
      <h2>{data.book.title}</h2>
      <p>
        {data.book.author}, {data.book.year}. Filed under {data.book.genre}.
      </p>
      <p>{data.book.summary}</p>
      <Link to="/books" search={{ genre: data.book.genre }}>
        More {data.book.genre} books
      </Link>
    </article>
  )
}
