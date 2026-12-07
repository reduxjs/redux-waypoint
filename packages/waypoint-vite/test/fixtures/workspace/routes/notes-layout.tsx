import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'
import { useState } from 'react'

import NoteCount from '../components/NoteCount'
import ProjectNote from '../components/ProjectNote'

/**
 * The layout stays mounted while the user moves between projects. It always pins beta's note, and shows the current
 * project's note in a slot whose props change with the project. A toggle reorders the two.
 */
export default function NotesLayout({ params, children }: RouteProps<typeof import('./notes-layout')>) {
  const [pinnedFirst, setPinnedFirst] = useState(true)
  const projectId = params.id ?? 'alpha'

  const pinned = (
    <aside aria-label="Pinned note" key="pinned">
      <ProjectNote projectId="beta" />
    </aside>
  )
  const current = (
    <section key="current" aria-label="Current project notes">
      <h2>Notes for {projectId}</h2>
      <ProjectNote projectId={projectId} />
      {children}
    </section>
  )

  return (
    <section>
      <h1>Project notes</h1>
      <nav aria-label="Project notes">
        <Link to="/notes/:id" params={{ id: 'alpha' }}>
          Alpha notes
        </Link>
        <Link to="/notes/:id" params={{ id: 'gamma' }}>
          Gamma notes
        </Link>
        <Link to="/note/:id" params={{ id: 'beta' }}>
          Latest note
        </Link>
      </nav>
      <button aria-pressed={pinnedFirst} onClick={() => setPinnedFirst(!pinnedFirst)}>
        Pinned note first
      </button>
      <NoteCount />
      {pinnedFirst ? [pinned, current] : [current, pinned]}
    </section>
  )
}
