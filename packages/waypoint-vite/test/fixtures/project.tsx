import type { ActionArgs, LoaderArgs, RequestMiddleware, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { Project } from './database.server'

import { action, response } from '@reduxjs/waypoint'
import * as v from 'valibot'

import { connect } from './connection'
import { title } from './shared'

type Module = typeof import('./project')

const readProject = connect('/records/waypoint-loader-only/')
const format = (project: Project) => title(project.name)

function load({ params }: LoaderArgs<Module>) {
  return { project: readProject(params.id ?? 'home'), label: format({ name: 'loaded' }) }
}

export { load as loader }

// A test sends this header to deny the request. Client builds must not contain the marker.
export const middleware: RequestMiddleware<Module>[] = [
  ({ request }) => {
    if (request.headers.has('x-waypoint-middleware-only')) return new Response(null, { status: 403 })
  },
]

// Client builds must not contain the marker the action returns.
export const actions = {
  rename: action({
    handler(input: { name: string }, _args: ActionArgs<Module>) {
      const parsed = v.safeParse(v.object({ name: v.string() }), input)
      if (!parsed.success) return response({ issues: [{ message: 'Invalid name.' }] }, { status: 422 })

      return { name: parsed.output.name, source: 'waypoint-action-only' }
    },
  }),
}

export function select(_state: unknown, { loaderData }: SelectArgs<Module>) {
  // The local readProject shadows the server binding. Only format is shared with the loader.
  const readProject = loaderData.project
  return { heading: format(readProject) }
}

export function Pending() {
  return title('pending')
}

export function ErrorBoundary() {
  return title('unavailable')
}

export default function Page({ data }: RouteProps<Module>) {
  return data.heading
}
