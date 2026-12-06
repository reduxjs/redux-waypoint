import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

import { readProjectDetail } from '../projects.server'

type Module = typeof import('./detail.server')

export function loader({ params, request }: LoaderArgs<Module>) {
  if (!params.id) throw new Error('Expected a project ID')
  return { id: params.id, detail: readProjectDetail(params.id, request) }
}

export default function Detail({ data }: RouteProps<Module>) {
  return (
    <>
      <p id="server-content">{data.detail}</p>
      <Link to="/projects/:id/edit" params={{ id: data.id }}>
        Edit detail
      </Link>
      {' · '}
      <Link to="/projects/:id" params={{ id: 'gamma' }}>
        View related project
      </Link>
    </>
  )
}
