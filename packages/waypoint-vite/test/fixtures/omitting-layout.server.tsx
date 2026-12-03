import type { LoaderArgs } from '@reduxjs/waypoint'

export async function loader({ request }: LoaderArgs<typeof import('./omitting-layout.server')>) {
  const url = new URL('/projects/layout/detail', process.env.PROJECT_SERVICE_ORIGIN)
  await fetch(url, { signal: request.signal })
  return {}
}

export default function Layout() {
  return <p>Server layout without children</p>
}
