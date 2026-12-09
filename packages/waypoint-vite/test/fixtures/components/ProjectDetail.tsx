import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'

type Module = typeof import('./ProjectDetail')

export async function loader({ request }: LoaderArgs<Module>) {
  const response = await fetch(new URL('/projects/managed/detail', process.env.PROJECT_SERVICE_ORIGIN), {
    signal: request.signal,
  })
  if (!response.ok) throw new globalThis.Error('Project detail unavailable')

  return { detail: await response.text() }
}

export function Pending() {
  return <p>Loading managed detail</p>
}

export function Error() {
  return <p>Managed detail unavailable</p>
}

export default function ProjectDetail({ loaderData }: ComponentProps<Module, {}>) {
  return <p>{loaderData.detail}</p>
}
