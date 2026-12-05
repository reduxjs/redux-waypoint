import type { LoaderArgs, RequestMiddleware, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore } from './store'

import { basename } from 'node:path'
import { findProject } from 'waypoint-probe-db'
import { z } from 'zod'

// run.ts executes the emitted loader in Node, so this specifier names the emitted file.
import { currentSession, requireSession } from './session.js'

type Module = typeof import('./project')

export const params = z.object({ projectId: z.coerce.number().optional() })
export const search = z.object({ limit: z.coerce.number().default(10) })

export const middleware: RequestMiddleware<Module>[] = [requireSession]

export function loader({ params, request, store, context }: LoaderArgs<Module, AppStore>) {
  const row = findProject(params.projectId?.toFixed() ?? basename(new URL(request.url).pathname))

  return {
    project: Promise.resolve({ id: row.id, name: row.name }),
    path: store.dispatch((_dispatch, getState) => getState().waypoint.pathname),
    session: context.get(currentSession),
    revision: 1,
  }
}

export function select(state: ReturnType<AppStore['getState']>, { loaderData, read }: SelectArgs<Module>) {
  const { name } = read(loaderData.project)
  return { ...loaderData, heading: state.compact ? name : name.toUpperCase() }
}

export default function Project({ data }: RouteProps<Module>) {
  return <h1>{data.heading}</h1>
}
