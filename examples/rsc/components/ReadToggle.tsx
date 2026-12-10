import { useState } from 'react'

export default function ReadToggle() {
  const [read, setRead] = useState(false)

  return (
    <label>
      <input type="checkbox" checked={read} onChange={(event) => setRead(event.currentTarget.checked)} /> I've read this
      article
    </label>
  )
}
