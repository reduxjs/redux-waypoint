import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./omitted-awaited-child')

export async function loader({ request }: LoaderArgs<Module>) {
  const response = await fetch(new URL('/projects/omitted-awaited/detail', process.env.PROJECT_SERVICE_ORIGIN), {
    signal: request.signal,
  })

  return { detail: await response.text() }
}

export default function OmittedAwaitedChild({ data }: RouteProps<Module>) {
  return <p>{data.detail}</p>
}
