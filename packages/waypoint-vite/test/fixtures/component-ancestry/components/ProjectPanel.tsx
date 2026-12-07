import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { useRouteData } from '@reduxjs/waypoint'
import * as v from 'valibot'

import ActivityNote from './ActivityNote'

type Module = typeof import('./ProjectPanel')
type Project = typeof import('../project')
type Inputs = { label: string }

export const props = v.strictObject({ label: v.string() })

export function loader(_args: LoaderArgs<Module, AppStore, Inputs>) {
  return {}
}

/** The panel reads the project that renders it, and shows the activity of the project’s current visit. */
export default function ProjectPanel({ label }: ComponentProps<Module, Inputs>) {
  const project = useRouteData<Project>('/projects/:id')

  return (
    <section aria-label="Panel">
      <p className="panel">{`${label} for ${project.data.name}, visit ${project.loaderData.visit}`}</p>
      <ActivityNote project={project.params.id} visit={project.loaderData.visit} />
    </section>
  )
}
