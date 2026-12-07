import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./selected')

export function loader({ request }: LoaderArgs<Module>) {
  async function detail() {
    const response = await fetch(new URL('/projects/selected/detail', process.env.PROJECT_SERVICE_ORIGIN), {
      signal: request.signal,
    })

    return response.text()
  }

  return { detail: detail() }
}

/** No route above this one has a Pending view, so the detail this selects is part of the destination's shell. */
export function select(_state: unknown, { loaderData, read }: SelectArgs<Module>) {
  return { detail: read(loaderData.detail) }
}

export default function Selected({ data }: RouteProps<Module>) {
  return <h1>{data.detail}</h1>
}
