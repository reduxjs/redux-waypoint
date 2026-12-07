import type { RouteProps } from '@reduxjs/waypoint'

import { useState } from 'react'

import ProjectNote from '../components/ProjectNote'

/** The page shows the same note as its layout's slot, and a note that only the browser ever asks to show. */
export default function Notes({ params }: RouteProps<typeof import('./notes')>) {
  const [extra, setExtra] = useState(false)

  return (
    <>
      <ProjectNote projectId={params.id ?? 'alpha'} />
      <button onClick={() => setExtra(true)}>Show another note</button>
      {extra && <ProjectNote projectId="extra" />}
    </>
  )
}
