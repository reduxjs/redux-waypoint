import type { Book as BookRecord } from '../../snippets/books'

import BookCover from '../walkthrough/BookCover.server'
import { ReviewsSlot } from './RenderingWalkthrough'
import { SaveButton } from './ReviewViews'

function BookDetails({ book }: { book: BookRecord }) {
  return (
    <div className="book-details">
      <BookCover id={book.id} />
      <div>
        <h3>{book.title}</h3>
        <div className="book-author">Alastair Reynolds</div>
        <p>A bounty hunter enters a city where a plague has twisted both buildings and memories.</p>
      </div>
    </div>
  )
}

// Excerpt
export default function Book({ book }: { book: BookRecord }) {
  return (
    <>
      <BookDetails book={book} />
      <SaveButton bookId={book.id} />
      <ReviewsSlot bookId={book.id} />
    </>
  )
}
