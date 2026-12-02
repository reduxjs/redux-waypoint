import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

import { readProjectText } from '../projects.server'

type Module = typeof import('./detail.server')

export function loader({ params, request }: LoaderArgs<Module>) {
  if (!params.id) throw new Error('Expected a project ID')
  return { detail: readProjectText(params.id, 'detail', request) }
}

export default function Detail({ data }: RouteProps<Module>) {
  return (
    <>
      <p id="server-content">{data.detail}</p>
      <Link to="/projects/:id" params={{ id: 'gamma' }}>
        View related project
      </Link>
    </>
  )
}
