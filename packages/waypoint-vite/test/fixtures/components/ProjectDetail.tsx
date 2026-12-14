import type { ComponentLoaderArgs, ComponentProps } from '@reduxjs/waypoint'

type Module = typeof import('./ProjectDetail')

export async function loader({ request }: ComponentLoaderArgs<{}>) {
  const response = await fetch(new URL('/projects/managed/detail', process.env.PROJECT_SERVICE_ORIGIN), {
    signal: request.signal,
  })
  if (!response.ok) throw new Error('Project detail unavailable')

  return { detail: await response.text() }
}

export function Pending() {
  return <p>Loading managed detail</p>
}

export function ErrorBoundary() {
  return <p>Managed detail unavailable</p>
}

export default function ProjectDetail({ loaderData }: ComponentProps<Module, {}>) {
  return <p>{loaderData.detail}</p>
}
