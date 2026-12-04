import type { RouteProps } from '@reduxjs/waypoint'

import { useState } from 'react'

import ProjectNote from '../components/ProjectNote'

export default function Notes({ params }: RouteProps<typeof import('./notes')>) {
  const [extra, setExtra] = useState(false)
  const projectId = params.id ?? 'alpha'

  return (
    <>
      <ProjectNote projectId={projectId} />
      <button onClick={() => setExtra(true)}>Show another note</button>
      {extra && <ProjectNote projectId="extra" />}
    </>
  )
}
