import type { Book } from '../../snippets/books'

import { RenderingCode } from '../Code.server'
import BookCover from '../walkthrough/BookCover.server'
import ReviewExperiment from './ReviewExperiment'

export default function RenderingDemo({ book }: { book: Book }) {
  return (
    <ReviewExperiment book={book} source={<RenderingCode />}>
      <div className="book-details">
        <BookCover id={book.id} />
        <div>
          <h3>{book.title}</h3>
          <div className="book-author">Alastair Reynolds</div>
          <p>A bounty hunter enters a city where a plague has twisted both buildings and memories.</p>
        </div>
      </div>
    </ReviewExperiment>
  )
}
