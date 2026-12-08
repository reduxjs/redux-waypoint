import type { ComponentProps } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

import { useState } from 'react'

type Module = typeof import('./Panel')
type Inputs = { title: string }

/** Shown while the content passed in to the panel streams. */
export function Pending({ title }: Inputs) {
  return <p id={`${title.toLowerCase()}-panel-pending`}>Loading {title}</p>
}

/** A managed component that its callers fill through children. The toggle runs in the browser. */
export default function Panel({ title, children }: ComponentProps<Module, Inputs> & { children: ReactNode }) {
  const [open, setOpen] = useState(true)

  return (
    <section aria-label={title}>
      <button aria-expanded={open} onClick={() => setOpen(!open)}>
        {title}
      </button>
      {open && children}
    </section>
  )
}
