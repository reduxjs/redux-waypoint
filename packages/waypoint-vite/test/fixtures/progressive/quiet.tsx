import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { readUpstream } from './upstream'

type Module = typeof import('./quiet')

export function loader({ request }: LoaderArgs<Module>) {
  return { quiet: readUpstream(request, '/quiet') }
}

/** Without a Pending view of its own, this route appears together with the shell. */
export default function Quiet({ data }: RouteProps<Module>) {
  return <p id="quiet">{data.quiet}</p>
}
