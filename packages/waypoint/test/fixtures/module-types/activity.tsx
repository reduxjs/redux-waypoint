import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./activity')

export async function loader({ request }: LoaderArgs<Module>) {
  const endpoint = new URL('/activity/summary', request.url)
  const response = await fetch(endpoint)

  return {
    status: response.status,
    summary: response.text(),
    deferred: { cursor: Promise.resolve(response.headers.get('Next-Cursor')) },
  }
}

export default function Activity({ data }: RouteProps<Module>) {
  return <p>{data.summary.toUpperCase()}</p>
}
