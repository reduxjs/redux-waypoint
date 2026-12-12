import type { ComponentProps, ErrorBoundaryProps, LoaderArgs } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { useRouteData } from '@reduxjs/waypoint'

type Module = typeof import('./ProjectStamp')
type Project = typeof import('../project')
type Inputs = { label: string }

// The browser loads a stamp the page didn't render with a request of its own.
export function loader(_args: LoaderArgs<Module, AppStore, Inputs>) {
  return {}
}

export function ErrorBoundary({ error }: ErrorBoundaryProps<Module, Inputs>) {
  return <p role="alert">Stamp error: {error.message}</p>
}

/** A managed component reads the route that renders it in its view, never in its selector. */
export default function ProjectStamp({ label }: ComponentProps<Module, Inputs>) {
  const project = useRouteData<Project>('/projects/:id')

  return (
    <p className="stamp">
      {`${label} for ${project.params.id}: ${project.data.title}, visit ${project.loaderData.visit}`}
    </p>
  )
}
