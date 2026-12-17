import type { Book } from '../../snippets/books'

import { BooksCode } from '../Code.server'
import BookCover from './BookCover.server'
import Walkthrough from './Walkthrough'

export default function LoaderDemo({ books }: { books: Book[] }) {
  // Keep one object per line so the diagram can trace each input to its list item.
  const rows = books.map(({ id, title }) => `    { "id": ${id}, "title": ${JSON.stringify(title)} }`)
  const result = `{\n  "books": [\n${rows.join(',\n')}\n  ]\n}`

  return (
    <Walkthrough titles={books.map((book) => book.title)}>
      <BooksCode result={result} />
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
    </Walkthrough>
  )
}
