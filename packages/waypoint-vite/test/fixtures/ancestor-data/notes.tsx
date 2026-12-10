import type { ErrorBoundaryProps, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { State } from './store'

import { useRouteData } from '@reduxjs/waypoint'
import { useLayoutEffect } from 'react'

import { HydrationMark } from './hydration'

type Module = typeof import('./notes')
type Project = typeof import('./project')

/** The notes select from the project's inputs and loader record, and read its detail once the browser asks. */
export function select(state: State, { routeData, read }: SelectArgs<Module>) {
  const project = routeData<Project>('/projects/:id')
  const summary = read(project.loaderData.summary)

  return {
    heading: `Notes for ${project.params.id}`,
    openTasks: `${summary.openTasks + state.edits} open tasks`,
    detail: state.readingDetail ? read(project.loaderData.detail) : 'Detail not requested',
  }
}

export function Pending() {
  return <p id="notes-pending">Notes pending</p>
}

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <section>
      <p id="notes-error">Notes error: {error.message}</p>
      {retry && <button onClick={retry}>Retry notes</button>}
    </section>
  )
}

export default function Notes({ data }: RouteProps<Module>) {
  const project = useRouteData<Project>('/projects/:id')

  useLayoutEffect(() => {
    console.info(`Notes show ${project.params.id} | ${project.data.name} | ${data.heading}`)
  })

  return (
    <section aria-label="Notes">
      <HydrationMark name="notes" />
      <h2 id="notes-heading">{data.heading}</h2>
      <p id="notes-project">{project.data.name}</p>
      <p id="notes-tasks">{data.openTasks}</p>
      <p id="notes-detail">{data.detail}</p>
    </section>
  )
}
