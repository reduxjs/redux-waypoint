import type { Book } from './books'

import { action, Form } from '@reduxjs/waypoint'

declare function getUnreadBooks(): Promise<Book[]>

// The server helper checks the ID and the reader's permissions.
declare function markBookAsRead(id: string): Promise<void>

// This sample isn't mounted in the website's route configuration.
type Props = Route.Props<{
  loader: typeof loader
  actions: typeof actions
}>

// Excerpt
export async function loader() {
  return { books: await getUnreadBooks() }
}

export const actions = {
  markRead: action({
    handler(input: { id: string }) {
      return markBookAsRead(input.id)
    },
  }),
}

function Unread({ data, actions }: Props) {
  return data.books.map(({ id, title }) => (
    <Form key={id} action={actions.markRead}>
      {title}
      <input type="hidden" name="id" value={id} />
      <button>Mark as read</button>
    </Form>
  ))
}
// End

export default Unread
