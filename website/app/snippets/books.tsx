import type { RouteProps } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

type Module = typeof import('./books')
type BookRecord = { id: string }

declare function getBooks(): Promise<BookRecord[]>
declare function BookList(props: {
  children: ReactNode
}): ReactNode
declare function Book(props: { book: BookRecord }): ReactNode

// Excerpt
export async function loader() {
  return { books: await getBooks() }
}

export default function Books({ data }: RouteProps<Module>) {
  return (
    <BookList>
      {data.books.map((book) => (
        <Book key={book.id} book={book} />
      ))}
    </BookList>
  )
}
