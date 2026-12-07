import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { useRouteData } from '@reduxjs/waypoint'
import * as v from 'valibot'

type Module = typeof import('./ProjectCard')
type Project = typeof import('../project')
type Inputs = { label: string }

export const props = v.strictObject({ label: v.string() })

export function loader(_args: LoaderArgs<Module, AppStore, Inputs>) {
  return {}
}

/** The card reads the project that renders it, below a root that renders only on the server. */
export default function ProjectCard({ label }: ComponentProps<Module, Inputs>) {
  const project = useRouteData<Project>('/projects/:id')

  return <p className="card">{`${label} for ${project.data.name}, visit ${project.loaderData.visit}`}</p>
}
