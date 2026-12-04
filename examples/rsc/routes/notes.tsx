import type { RouteProps } from '@reduxjs/waypoint'

import { useState } from 'react'

import NoteCount from '../components/NoteCount'
import ProjectNote from '../components/ProjectNote'

export default function Notes({ params }: RouteProps<typeof import('./notes')>) {
  const [extra, setExtra] = useState(false)
  const projectId = params.id ?? 'alpha'

  return (
    <section>
      <h2>Project notes</h2>
      <NoteCount />
      <ProjectNote projectId={projectId} />
      <ProjectNote projectId={projectId} />
      <ProjectNote projectId="beta" />
      <button onClick={() => setExtra(true)}>Show another note</button>
      {extra && <ProjectNote projectId="extra" />}
    </section>
  )
}
