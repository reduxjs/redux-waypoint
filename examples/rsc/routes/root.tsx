import type { RouteProps } from '@reduxjs/waypoint'

export default function Root({ children }: RouteProps<typeof import('./root')>) {
  return (
    <main>
      <title>Waypoint projects</title>
      <link rel="icon" href="data:," />
      <h1>Projects</h1>
      {children}
    </main>
  )
}
