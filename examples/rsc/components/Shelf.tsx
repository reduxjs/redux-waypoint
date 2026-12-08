import type { ComponentProps } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

import { useState } from 'react'

type Module = typeof import('./Shelf')
type Inputs = { title: string }

/** Shown in the shelf's place while the content passed to it is still on its way. */
export function Pending({ title }: Inputs) {
  return <p className="meta">Finding {title.toLowerCase()}…</p>
}

/**
 * The Pending export makes this a managed component, so it hydrates and folds away in the browser even when a Server
 * Component renders it. The Server Component fills it through `children`, and the browser receives that content
 * already rendered.
 */
export default function Shelf({ title, children }: ComponentProps<Module, Inputs> & { children: ReactNode }) {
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
