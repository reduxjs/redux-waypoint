import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./streamed-child')

export async function loader({ request }: LoaderArgs<Module>) {
  const response = await fetch(new URL('/projects/streamed/detail', process.env.PROJECT_SERVICE_ORIGIN), {
    signal: request.signal,
  })

  return { detail: await response.text() }
}

export function Pending() {
  return <p>Child pending</p>
}

export default function StreamedChild({ data }: RouteProps<Module>) {
  return <p>{data.detail}</p>
}
