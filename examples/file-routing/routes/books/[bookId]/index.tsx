import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { Link, response } from '@reduxjs/waypoint'

import { findBook } from '../../../books.server'

type Module = typeof import('./index')

/** An unknown book still renders this page inside both layouts, with a 404 status for browsers and crawlers. */
export function loader({ params }: LoaderArgs<Module>) {
  const { bookId } = params
  if (!bookId || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(bookId)) {
    return new Response('Invalid book ID', { status: 400 })
  }

  const book = findBook(bookId)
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
