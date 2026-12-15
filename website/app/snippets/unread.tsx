import type { RouteProps } from '@reduxjs/waypoint'

import { action } from '@reduxjs/waypoint'

type Module = typeof import('./unread')

declare function saveReadStatus(id: string): Promise<void>

export const actions = {
  markRead: action({
    handler(input: { id: string }) {
      return saveReadStatus(input.id)
    },
  }),
}

// Excerpt
import { Form } from '@reduxjs/waypoint'

function MarkAsRead({
  bookId,
  markRead,
}: {
  bookId: string
  markRead: RouteProps<Module>['actions']['markRead']
}) {
  return (
    <Form action={markRead}>
      <input type="hidden" name="id" value={bookId} />
      <button type="submit">Mark as read</button>
    </Form>
  )
}
// End

export default function Unread({ actions }: RouteProps<Module>) {
  return <MarkAsRead bookId="42" markRead={actions.markRead} />
}
