import type { Book } from '../../snippets/books'

import { BooksCode } from '../Code.server'
import BookCover from '../walkthrough/BookCover.server'
import ActionWalkthrough from './ActionWalkthrough'

export default function ActionDemo({ books }: { books: Book[] }) {
  const illustrated = books.map((book) => ({ ...book, cover: <BookCover id={book.id} /> }))

  return (
    <ActionWalkthrough books={illustrated}>
      <BooksCode file="unread" books={books} />
    </ActionWalkthrough>
  )
}
