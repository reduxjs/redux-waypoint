import type { RouteProps } from '@reduxjs/waypoint'

export default function Project({ params }: RouteProps<typeof import('./project')>) {
  return <h2>Project {params.projectId}</h2>
}
