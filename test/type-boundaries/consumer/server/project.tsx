import type { ActionArgs, LoaderArgs, RequestMiddleware, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore } from './store'

import { action } from '@reduxjs/waypoint'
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

// The schema reads `pinned` as text and parses it to a boolean, so the browser and the handler see different types.
export const actions = {
  rename: action({
    input: z.object({ name: z.string().trim().min(1), pinned: z.stringbool().optional() }),
    preserve: ['name'],
    async handler({ name, pinned }, { params, context }: ActionArgs<Module, AppStore>) {
      const row = findProject(params.projectId?.toFixed() ?? name)

      return { id: row.id, name, pinned: pinned ?? false, renamedBy: context.get(currentSession).name }
    },
  }),
  refresh: action({ handler: (_input, { store }) => ({ path: store.getState().waypoint.pathname }) }),
  // A form sends text, so a Form can't submit an input that must already be a number.
  reorder: action({
    input: z.object({ position: z.number().int() }),
    handler: ({ position }) => ({ position }),
  }),
  // The browser shows the saved note from the answer, so the page doesn't refresh.
  note: action({
    input: z.object({ text: z.string().trim().min(1) }),
    revalidate: false,
    handler: ({ text }) => ({ text, savedAt: 1 }),
  }),
}

void action({
  input: z.object({ name: z.string() }),
  // @ts-expect-error An action can preserve only fields its input names.
  preserve: ['nmae'],
  handler() {},
})

// run.ts loads this module, and action() would reject the option when it ran, so only the compiler sees this one.
void (() =>
  action({
    input: z.object({ name: z.string() }),
    // @ts-expect-error The option is true or false, not a policy name.
    revalidate: 'none',
    handler() {},
  }))

export function select(state: ReturnType<AppStore['getState']>, { loaderData, read }: SelectArgs<Module>) {
  const { name } = read(loaderData.project)
  return { ...loaderData, heading: state.compact ? name : name.toUpperCase() }
}

export default function Project({ data }: RouteProps<Module>) {
  return <h1>{data.heading}</h1>
}
