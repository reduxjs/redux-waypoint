import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import Stamp from './components/Stamp'
import { readUpstream } from './upstream'

type Module = typeof import('./stamped')

export function loader({ request }: LoaderArgs<Module>) {
  return { note: readUpstream(request, '/stamped') }
}

export function Pending() {
  return <p id="stamped-pending">Loading stamped</p>
}

export default function Stamped({ data }: RouteProps<Module>) {
  return (
    <section id="stamped">
      <p>{data.note}</p>
      <Stamp />
    </section>
  )
}
