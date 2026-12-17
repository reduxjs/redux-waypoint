import type { Book as BookRecord } from '../../snippets/books'

import { RenderingCode } from '../Code.server'
import Book from './Book.server'
import RenderingWalkthrough from './RenderingWalkthrough'

export default function RenderingDemo({ book }: { book: BookRecord }) {
  return (
    <RenderingWalkthrough bookId={book.id} source={<RenderingCode />}>
      <Book book={book} />
    </RenderingWalkthrough>
  )
}
