import type { RouteProps } from '@reduxjs/waypoint'

import Schedule from '../components/Schedule'

class Project {
  name = 'Waypoint'
}

export function loader() {
  return { project: new Project(), heading: (project: Project) => project.name.toUpperCase() }
}

export default function Home({ data }: RouteProps<typeof import('./index.server')>) {
  return (
    <main>
      <h1>{data.heading(data.project)}</h1>
      <Schedule />
    </main>
  )
}
