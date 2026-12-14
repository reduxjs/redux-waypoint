import type { ComponentLoaderArgs, ComponentProps } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { useRouteData } from '@reduxjs/waypoint'

import { nextVisit } from '../visits.server'

type Module = typeof import('./ProjectBadge')
type Project = typeof import('../project')
type Inputs = { label: string }

// The browser could load a badge with a request of its own, so a refresh renders the badges the page shows.
export function loader({ props }: ComponentLoaderArgs<Inputs, AppStore>) {
  if (typeof props.label !== 'string') throw new Error('Invalid badge label')

  return { visit: nextVisit(`badge/${props.label}`) }
}

export default function ProjectBadge({ label, loaderData }: ComponentProps<Module, Inputs>) {
  const project = useRouteData<Project>('/projects/:id')

  return (
    <p className="badge">
      {`${label} for ${project.params.id}: project visit ${project.loaderData.visit}, badge visit ${loaderData.visit}`}
    </p>
  )
}
