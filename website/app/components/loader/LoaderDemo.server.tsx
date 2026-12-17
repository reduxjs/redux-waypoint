import type { Book } from '../../snippets/books'

import { BooksCode } from '../Code.server'
import BookCover from '../walkthrough/BookCover.server'
import LoaderWalkthrough from './LoaderWalkthrough'

export default function LoaderDemo({ books }: { books: Book[] }) {
  return (
    <LoaderWalkthrough titles={books.map((book) => book.title)}>
      <BooksCode file="books" books={books} />
      <div className="reading-list">
        <h3>Reading list</h3>
        <ul>
          {books.map((book) => (
            <li key={book.id}>
              <span className="skeleton" aria-hidden="true" />
              <span className="book">
                <BookCover id={book.id} />
                {book.title}
              </span>
            </li>
          ))}
        </ul>
      </div>
    </LoaderWalkthrough>
  )
}
