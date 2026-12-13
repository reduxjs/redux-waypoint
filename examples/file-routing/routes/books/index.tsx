import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { Link, response } from '@reduxjs/waypoint'

import { listBooks } from '../../books.server'

type Module = typeof import('./index')

/** Every visitor sees the same catalog, so a shared cache may keep the page for five minutes. */
export function loader({ search }: LoaderArgs<Module>) {
  const { genre = 'all', sort = 'title' } = search
  if (genre !== 'all' && genre !== 'fiction' && genre !== 'history' && genre !== 'science') {
    return new Response('Invalid genre', { status: 400 })
  }
  if (sort !== 'title' && sort !== 'year') return new Response('Invalid sort', { status: 400 })

  return response(
    { books: listBooks(genre, sort), genre, sort },
    { headers: { 'Cache-Control': 'public, max-age=300' } },
  )
}

export default function Books({ data }: RouteProps<Module>) {
  const otherSort = data.sort === 'year' ? 'title' : 'year'

  return (
    <>
      <p>
        Showing {data.genre === 'all' ? 'every genre' : data.genre}, sorted by {data.sort}.{' '}
        <Link to="/books" search={{ genre: data.genre, sort: otherSort }}>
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
