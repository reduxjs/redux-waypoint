import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./superseded')

export async function loader({ request }: LoaderArgs<Module>) {
  const response = await fetch(new URL('/projects/superseded/detail', process.env.PROJECT_SERVICE_ORIGIN), {
    signal: request.signal,
  })

  return { detail: await response.text() }
}

export default function Superseded({ data }: RouteProps<Module>) {
  return <h1 id="superseded">{data.detail}</h1>
}
