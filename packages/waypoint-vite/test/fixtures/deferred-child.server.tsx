import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./deferred-child.server')

/** The detail is a deferred field, so the page responds without waiting for it. */
export function loader({ request }: LoaderArgs<Module>) {
  async function readDetail() {
    const url = new URL('/projects/child/detail', process.env.PROJECT_SERVICE_ORIGIN)
    const response = await fetch(url, { signal: request.signal })

    return response.text()
  }

  return { detail: readDetail() }
}

export default function Child({ data }: RouteProps<Module>) {
  return <p>{data.detail}</p>
}
