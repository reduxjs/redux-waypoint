import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { readUpstream } from './upstream'

type Module = typeof import('./board')

export function loader({ request }: LoaderArgs<Module>) {
  return { title: readUpstream(request, '/board') }
}

export function Pending() {
  return <p id="board-pending">Loading board</p>
}

export default function Board({ data, children }: RouteProps<Module>) {
  return (
    <section id="board">
      <h2>{data.title}</h2>
      {children}
    </section>
  )
}
