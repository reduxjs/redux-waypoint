import { useState } from 'react'

/**
 * A client component rendered inside the Server Component article, as its index route. It hydrates in the browser and
 * keeps its state there. Each article starts a new instance, so every article starts unread.
 */
export default function ReadToggle() {
  const [read, setRead] = useState(false)

  return (
    <label>
      <input type="checkbox" checked={read} onChange={(event) => setRead(event.currentTarget.checked)} /> I've read this
      article
    </label>
  )
}
