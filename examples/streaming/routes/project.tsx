import type { ErrorProps, LoaderArgs, PendingProps, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { ActivityEntry } from '../projects.server'

import { Suspense, use } from 'react'
import { z } from 'zod'

import { findProject, readActivity, readSummary } from '../projects.server'

type Module = typeof import('./project')

export const params = z.object({ id: z.string() })

/** An unknown project answers 404 in place of the page, so the response waits for the loader. */
export const loaderResponse = 'blocking'

/**
 * The loader answers right away. The project is a ready value, while the summary and the activity are promises the
 * loader doesn't wait for. Waypoint streams each one to the browser when it settles, so waiting for the loader doesn't
 * hold the page back.
 */
export function loader({ params, request }: LoaderArgs<Module>) {
  const project = findProject(params.id)
  if (!project) throw new Response('There is no project with that ID.', { status: 404 })

  return {
    project,
    summary: readSummary(project.id, request.signal),
    activity: readActivity(project.id, request.signal),
  }
}

/**
 * `read` waits for the summary, so this route shows its `Pending` view until the summary arrives. The activity isn't
 * read here, so it doesn't hold the page back.
 */
export function select(_state: unknown, { loaderData, read }: SelectArgs<Module>) {
  return { project: loaderData.project, summary: read(loaderData.summary) }
}

/** Shown in place of the page until `select` has everything it reads. */
export function Pending({ params }: PendingProps<Module>) {
  return <p role="status">Loading the {params.id} summary…</p>
}

/**
 * Shown when the loader or the summary fails. The details of a server error stay on the server, so this view says what
 * failed in its own words. `retry` runs the loader again.
 */
export function Error({ params, retry }: ErrorProps<Module>) {
  return (
    <section role="alert">
      <p>The {params.id} project couldn't be loaded.</p>
      {retry && <button onClick={retry}>Try again</button>}
    </section>
  )
}

/** React's `use` suspends until the activity arrives, and the nearest `<Suspense>` shows its fallback meanwhile. */
function Activity({ activity }: { activity: Promise<ActivityEntry[]> }) {
  return (
    <ul>
      {use(activity).map((entry) => (
        <li key={entry.id}>
          {entry.when}: {entry.text}
        </li>
      ))}
    </ul>
  )
}

export default function Project({ data, loaderData }: RouteProps<Module>) {
  const { project, summary } = data

  return (
    <article>
      <h2>{project.name}</h2>
      <dl>
        <dt>Owner</dt>
        <dd>{project.owner}</dd>
        <dt>Open tasks</dt>
        <dd>{summary.openTasks}</dd>
        <dt>Completed tasks</dt>
        <dd>{summary.completedTasks}</dd>
        <dt>Health</dt>
        <dd>{summary.health}</dd>
      </dl>

      <h3>Recent activity</h3>
      <Suspense fallback={<p role="status">Loading activity…</p>}>
        <Activity activity={loaderData.activity} />
      </Suspense>
    </article>
  )
}
