import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./shell')

/** The loader awaits its read, so the server answers only once the read settles. */
export async function loader({ request }: LoaderArgs<Module>) {
  const response = await fetch(new URL('/projects/shell/detail', process.env.PROJECT_SERVICE_ORIGIN), {
    signal: request.signal,
  })

  return { detail: await response.text() }
}

export default function Shell({ data }: RouteProps<Module>) {
  return <h1>{data.detail}</h1>
}
