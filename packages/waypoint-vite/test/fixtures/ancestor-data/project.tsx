import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore, State } from './store'

import { action, Link, useNavigation, useRevalidate } from '@reduxjs/waypoint'
import { Fragment, Suspense, useLayoutEffect } from 'react'
import { useDispatch } from 'react-redux'
import * as v from 'valibot'

import { useHydrated } from './hydration'
import { nextVisit } from './visits.server'

type Module = typeof import('./project')
type Summary = { id: string; openTasks: number }

export const actions = {
  // Saving changes nothing the page shows, but a successful mutation refreshes the page all the same.
  save: action({ input: v.object({}), handler: () => ({ saved: true }) }),
}

function parseSummary(text: string): Summary {
  return JSON.parse(text)
}

/** Every deferred field reads the project service, so a test decides when each one arrives and whether it fails. */
export function loader({ params, request }: LoaderArgs<Module, AppStore>) {
  if (!params.id) throw new Error('Missing project ID')

  async function read(field: string) {
    const url = new URL(`/projects/${params.id}/${field}`, process.env.PROJECT_SERVICE_ORIGIN)
    const response = await fetch(url, { signal: request.signal })
    if (!response.ok) throw new Error(`The project’s ${field} is unavailable`)

    return response.text()
  }

  return {
    id: params.id,
    visit: nextVisit(params.id),
    summary: read('summary').then(parseSummary),
    update: read('update'),
    detail: read('detail'),
  }
}

/** The project waits for its summary. Only a browser that follows updates waits for the update too. */
export function select(state: State, { params, loaderData, read }: SelectArgs<Module>) {
  const summary = read(loaderData.summary)

  return {
    name: `Project ${summary.id}`,
    title: state.edits > 0 ? `Project ${params.id} (edit ${state.edits})` : `Project ${params.id}`,
    update: state.following ? read(loaderData.update) : 'Not following',
  }
}

function ChildSuspended() {
  useLayoutEffect(() => {
    console.info('Child suspended')
  }, [])

  return <p id="child-suspended">Child suspended</p>
}

/** The controls hydrate on their own, so the project's Suspense boundary receives no update until its data changes. */
function Controls({ id, save }: { id: string; save: RouteProps<Module>['actions']['save'] }) {
  const dispatch = useDispatch()
  const revalidate = useRevalidate()
  const navigation = useNavigation()
  const hydrated = useHydrated()

  return (
    <nav id="project-hydrated" data-ready={hydrated}>
      <output aria-label="Navigation">{navigation.state}</output>
      <button disabled={!hydrated} onClick={() => dispatch({ type: 'edit' })}>
        Edit project
      </button>
      <button disabled={!hydrated} onClick={() => dispatch({ type: 'follow' })}>
        Follow updates
      </button>
      <button disabled={!hydrated} onClick={() => dispatch({ type: 'readDetail' })}>
        Read detail
      </button>
      <button disabled={!hydrated} onClick={revalidate}>
        Refresh project
      </button>
      <button disabled={!hydrated} onClick={() => save({})}>
        Save project
      </button>
      <Link to="/projects/:id/activity" params={{ id }}>
        Project activity
      </Link>
      {['p1', 'p2', 'p3'].map((id) => (
        <Fragment key={id}>
          <Link to="/projects/:id/overview" params={{ id }}>{`${id} overview`}</Link>
          <Link to="/projects/:id/notes" params={{ id }}>{`${id} notes`}</Link>
        </Fragment>
      ))}
    </nav>
  )
}

export default function Project({ data, loaderData, actions, children }: RouteProps<Module>) {
  return (
    <main>
      <link rel="icon" href="data:," />
      <h1 id="project-name">{data.name}</h1>
      <p id="project-title">{data.title}</p>
      <p id="project-update">{data.update}</p>
      <p id="project-visit">Visit {loaderData.visit}</p>
      <Controls id={loaderData.id} save={actions.save} />
      <Suspense fallback={<ChildSuspended />}>{children}</Suspense>
    </main>
  )
}
