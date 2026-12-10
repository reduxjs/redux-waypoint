import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { readUpstream } from './upstream'

type Module = typeof import('./shell')

export function loader({ request }: LoaderArgs<Module>) {
  return { title: readUpstream(request, '/shell') }
}

export function Pending() {
  return <p id="shell-pending">Loading shell</p>
}

/** No other route but the card has an ErrorBoundary, so this one shows their failures. */
export function ErrorBoundary() {
  return <p id="shell-error">Shell unavailable</p>
}

export default function Shell({ data, children }: RouteProps<Module>) {
  return (
    <main>
      <h1>{data.title}</h1>
      {children}
    </main>
  )
}
