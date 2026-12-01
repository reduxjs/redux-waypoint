import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { Project } from './database.server'

import { connect } from './connection'
import { title } from './shared'

type Module = typeof import('./project')

const readProject = connect('/records/waypoint-loader-only/')
const format = (project: Project) => title(project.name)

function load({ params }: LoaderArgs<Module>) {
  return { project: readProject(params.id ?? 'home'), label: format({ name: 'loaded' }) }
}

export { load as loader }

export function select(_state: unknown, { loaderData }: SelectArgs<Module>) {
  // The local readProject shadows the server binding. Only format is shared with the loader.
  const readProject = loaderData.project
  return { heading: format(readProject) }
}

export function Pending() {
  return title('pending')
}

export function Error() {
  return title('unavailable')
}

export default function Page({ data }: RouteProps<Module>) {
  return data.heading
}
