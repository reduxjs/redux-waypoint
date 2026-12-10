import type { ReactNode } from 'react'

import { useState } from 'react'

import { dayOf } from '../calendar'

export function Agenda({ start, children }: { start: Date; children: ReactNode }) {
  const [open, setOpen] = useState(true)

  return (
    <section>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        Agenda for {dayOf(start)}
      </button>
      {open && children}
    </section>
  )
}
