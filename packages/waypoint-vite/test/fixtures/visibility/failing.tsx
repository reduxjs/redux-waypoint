import type { ErrorBoundaryProps, LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./failing')

export function loader({ request }: LoaderArgs<Module>) {
  async function detail() {
    const response = await fetch(new URL('/projects/failing/detail', process.env.PROJECT_SERVICE_ORIGIN), {
      signal: request.signal,
    })
    if (!response.ok) throw new Error('Private upstream failure')

    return response.text()
  }

  return { detail: detail() }
}

export function select(_state: unknown, { loaderData, read }: SelectArgs<Module>) {
  return { detail: read(loaderData.detail) }
}

export function Pending() {
  return <p>Failing pending</p>
}

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <section>
      <p>Failing error: {error.message}</p>
      {retry && <button onClick={retry}>Retry</button>}
    </section>
  )
}

export default function Failing({ data }: RouteProps<Module>) {
  return <p>{data.detail}</p>
}
