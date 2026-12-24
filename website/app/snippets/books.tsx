export type Book = { id: number; title: string }

declare function getBooks(): Promise<Book[]>

// Excerpt
export async function loader() {
  return { books: await getBooks() }
}

export default function Books({
  data,
}: Route.Props<typeof loader>) {
  return (
    <ul>
      {data.books.map((book) => (
        <li key={book.id}>{book.title}</li>
      ))}
    </ul>
  )
}
