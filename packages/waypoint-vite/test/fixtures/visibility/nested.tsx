import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./nested')

export async function loader({ request }: LoaderArgs<Module>) {
  const response = await fetch(new URL('/projects/nested/detail', process.env.PROJECT_SERVICE_ORIGIN), {
    signal: request.signal,
  })

  return { detail: await response.text() }
}

export function Pending() {
  return <p id="nested-pending">Nested pending</p>
}

export default function Nested({ data, children }: RouteProps<Module>) {
  return (
    <section>
      <h1>{data.detail}</h1>
      {children}
    </section>
  )
}
