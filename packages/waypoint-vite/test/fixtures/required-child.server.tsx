import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./required-child.server')

export async function loader({ request }: LoaderArgs<Module>) {
  const url = new URL('/projects/child/detail', process.env.PROJECT_SERVICE_ORIGIN)
  const response = await fetch(url, { signal: request.signal })
  if (!response.ok) throw new Error('Private child loader failure')

  return { detail: await response.text() }
}

export default function Child({ data }: RouteProps<Module>) {
  return <p>{data.detail}</p>
}
