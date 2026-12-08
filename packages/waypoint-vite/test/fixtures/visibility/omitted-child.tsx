import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./omitted-child')

export async function loader({ request }: LoaderArgs<Module>) {
  const response = await fetch(new URL('/projects/omitted/detail', process.env.PROJECT_SERVICE_ORIGIN), {
    signal: request.signal,
  })

  return { detail: await response.text() }
}

export default function OmittedChild({ data }: RouteProps<Module>) {
  return <p>{data.detail}</p>
}
