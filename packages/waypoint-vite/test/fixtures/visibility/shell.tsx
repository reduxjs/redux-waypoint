import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./shell')

/** No route above this one has a Pending view, so its read is part of the destination's shell. */
export async function loader({ request }: LoaderArgs<Module>) {
  const response = await fetch(new URL('/projects/shell/detail', process.env.PROJECT_SERVICE_ORIGIN), {
    signal: request.signal,
  })

  return { detail: await response.text() }
}

export default function Shell({ data }: RouteProps<Module>) {
  return <h1>{data.detail}</h1>
}
