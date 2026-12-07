import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState } from '../store'

import { Link } from '@reduxjs/waypoint'

import { readProjectDetail } from '../projects.server'

type Module = typeof import('./detail.server')
type Project = typeof import('./project')

export function loader({ params, request }: LoaderArgs<Module>) {
  if (!params.id) throw new Error('Expected a project ID')
  return { detail: readProjectDetail(params.id, request) }
}

/** A Server Component reads the routes above it here, and receives what it selects as props. */
export function select(_state: AppState, { loaderData, routeData }: SelectArgs<Module>) {
  return { id: routeData<Project>('/projects/:id').params.id, detail: loaderData.detail }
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
