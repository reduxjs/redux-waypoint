import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./nested-child')

export async function loader({ request }: LoaderArgs<Module>) {
  const response = await fetch(new URL('/projects/nested-child/detail', process.env.PROJECT_SERVICE_ORIGIN), {
    signal: request.signal,
  })

  return { detail: await response.text() }
}

export function Pending() {
  return <p id="nested-child-pending">Nested child pending</p>
}

export default function NestedChild({ data }: RouteProps<Module>) {
  return <p>{data.detail}</p>
}
