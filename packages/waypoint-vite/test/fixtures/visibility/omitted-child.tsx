import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./omitted-child')

export function loader({ request }: LoaderArgs<Module>) {
  async function detail() {
    const response = await fetch(new URL('/projects/omitted/detail', process.env.PROJECT_SERVICE_ORIGIN), {
      signal: request.signal,
    })

    return response.text()
  }

  return { detail: detail() }
}

export function select(_state: unknown, { loaderData, read }: SelectArgs<Module>) {
  return { detail: read(loaderData.detail) }
}

export default function OmittedChild({ data }: RouteProps<Module>) {
  return <p>{data.detail}</p>
}
