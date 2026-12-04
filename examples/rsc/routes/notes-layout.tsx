import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'
import { useState } from 'react'

import NoteCount from '../components/NoteCount'
import ProjectNote from '../components/ProjectNote'

export default function NotesLayout({ params, children }: RouteProps<typeof import('./notes-layout')>) {
  const [pinnedFirst, setPinnedFirst] = useState(true)
  const projectId = params.id ?? 'alpha'

  const pinned = (
    <aside aria-label="Pinned note" key="pinned">
      <h3>Pinned note</h3>
      <ProjectNote projectId="beta" />
    </aside>
  )
  const current = (
    <section key="current" aria-label="Current project notes">
      <h3>Notes for {projectId}</h3>
      <ProjectNote projectId={projectId} />
      {children}
    </section>
  )

  return (
    <section>
      <h2>Project notes</h2>
      <nav aria-label="Project notes">
        <Link to="/notes/alpha">Alpha notes</Link>
        {' · '}
        <Link to="/notes/gamma">Gamma notes</Link>
      </nav>
      <button aria-pressed={pinnedFirst} onClick={() => setPinnedFirst(!pinnedFirst)}>
        Pinned note first
      </button>
      <NoteCount />
      {pinnedFirst ? [pinned, current] : [current, pinned]}
    </section>
  )
}
