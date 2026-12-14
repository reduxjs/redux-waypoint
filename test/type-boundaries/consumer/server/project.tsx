import type { ActionArgs, LoaderArgs, RequestMiddleware, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore } from './store'

import { action, response } from '@reduxjs/waypoint'
import { basename } from 'node:path'
import { findProject } from 'waypoint-probe-db'
import { z } from 'zod'

// run.ts executes the emitted loader in Node, so this specifier names the emitted file.
import { currentSession, requireSession } from './session.js'

type Module = typeof import('./project')

export const middleware: RequestMiddleware<Module>[] = [requireSession]

export function loader({ params, request, store, context }: LoaderArgs<Module, AppStore>) {
  const row = findProject(params.projectId ?? basename(new URL(request.url).pathname))

  return {
    project: Promise.resolve({ id: row.id, name: row.name }),
    path: store.dispatch((_dispatch, getState) => getState().waypoint.pathname),
    session: context.get(currentSession),
    revision: 1,
  }
}

const renameInput = z.object({ name: z.string().trim().min(1), pinned: z.stringbool().optional() })
export const actions = {
  rename: action({
    preserve: ['name'],
    async handler(input: z.input<typeof renameInput>, { params, context }: ActionArgs<Module, AppStore>) {
      const parsed = renameInput.safeParse(input)
      if (!parsed.success)
        return response({ issues: [{ path: ['name'], message: 'Invalid name.' }] }, { status: 'unprocessable_content' })

      const { name, pinned } = parsed.data
      const row = findProject(params.projectId ?? name)

      return { id: row.id, name, pinned: pinned ?? false, renamedBy: context.get(currentSession).name }
    },
  }),
  refresh: action({ handler: (_input, { store }) => ({ path: store.getState().waypoint.pathname }) }),
  // A form sends text, so a Form can't submit an input that must already be a number.
  reorder: action({
    handler: ({ position }: { position: number }) => ({ position }),
  }),
  // The browser shows the saved note from the answer, so the page doesn't refresh.
  note: action({
    revalidate: false,
    handler: ({ text }: { text: string }) => ({ text: text.trim(), savedAt: 1 }),
  }),
}

void action({
  // @ts-expect-error An action can preserve only fields its input names.
  preserve: ['nmae'],
  handler(_input: { name: string }) {},
})

// run.ts loads this module, and action() would reject the option when it ran, so only the compiler sees this one.
void (() =>
  action({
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
