import type { ReactNode } from 'react'

import { useState } from 'react'

/** Keep the shelf interactive while its server-rendered children stream in. */
export default function Shelf({ title, children }: { title: string; children: ReactNode }) {
  const [open, setOpen] = useState(true)

  return (
    <aside>
      <h3>
        <button aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? '▾' : '▸'} {title}
        </button>
      </h3>
      {open && children}
    </aside>
  )
}
