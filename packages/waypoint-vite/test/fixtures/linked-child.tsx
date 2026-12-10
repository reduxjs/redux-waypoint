import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { readDetail } from './linked-reads.server'

type Module = typeof import('./linked-child')

export function loader({ params, request }: LoaderArgs<Module>) {
  if (!params.id) throw new Error('Expected an owner ID')
  return { detail: readDetail(`${params.id}-child`, request.signal) }
}

export function Pending() {
  return <p id="child-pending">Loading child</p>
}

/** It has a Pending view but no ErrorBoundary, so its owner's ErrorBoundary shows any failure. */
export default function Child({ data }: RouteProps<Module>) {
  return <p id="child">{data.detail}</p>
}
