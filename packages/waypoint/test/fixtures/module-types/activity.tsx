import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./activity')

interface ActivitySummary {
  status: number
  summary: Promise<string>
  deferred: { cursor: Promise<string | null> }
}

function readSummary(response: Response): ActivitySummary {
  return {
    status: response.status,
    summary: response.text(),
    deferred: { cursor: Promise.resolve(response.headers.get('Next-Cursor')) },
  }
}

export async function loader({ request }: LoaderArgs<Module>) {
  const endpoint = new URL('/activity/summary', request.url)
  return readSummary(await fetch(endpoint))
}

export default function Activity({ data }: RouteProps<Module>) {
  return <p>{data.summary.toUpperCase()}</p>
}
