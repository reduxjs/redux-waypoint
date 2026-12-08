import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./streamed-child')

export function loader({ request }: LoaderArgs<Module>) {
  async function detail() {
    const response = await fetch(new URL('/projects/streamed/detail', process.env.PROJECT_SERVICE_ORIGIN), {
      signal: request.signal,
    })

    return response.text()
  }

  return { detail: detail() }
}

export function select(_state: unknown, { loaderData, read }: SelectArgs<Module>) {
  return { detail: read(loaderData.detail) }
}

export function Pending() {
  return <p>Child pending</p>
}

export default function StreamedChild({ data }: RouteProps<Module>) {
  return <p>{data.detail}</p>
}
