import type { ErrorProps, LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState } from '../store'

import { Link } from '@reduxjs/waypoint'
import { useDispatch } from 'react-redux'
import { z } from 'zod'

import { getProject } from '../projects.server'
import { toggleStar } from '../store'

type Module = typeof import('./project')

/**
 * Project IDs are lowercase slugs such as `community-garden`. Any other `:projectId` answers 400 before a loader
 * runs. The tasks route reuses this schema, so its loader receives the same validated value.
 */
export const params = z.object({
  projectId: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'Use a lowercase slug.'),
})

export function loader({ params }: LoaderArgs<Module>) {
  return { project: getProject(params.projectId) }
}

/**
 * The selector combines the loader's project with the browser's Redux state. It runs again when the star changes, and
 * every page inside this layout that reads the project's `data` sees the new value.
 */
export function select(state: AppState, { params, loaderData }: SelectArgs<Module>) {
  return { ...loaderData.project, starred: state.starred.includes(params.projectId) }
}

/** Shown in place of the project when its loader fails, for example for a project that doesn't exist. */
export function Error({ params }: ErrorProps<Module>) {
  return (
    <p role="alert">
      There's no project named {params.projectId}. <Link to="/">See all projects</Link>
    </p>
  )
}

export default function Project({ data, params, children }: RouteProps<Module>) {
  const dispatch = useDispatch()
  const { projectId } = params

  return (
    <section>
      <h2>
        {data.name}{' '}
        <button aria-pressed={data.starred} onClick={() => dispatch(toggleStar(projectId))}>
          {data.starred ? '★ Starred' : '☆ Star'}
        </button>
      </h2>
      <nav>
        <Link to="/projects/:projectId" params={{ projectId }}>
          Overview
        </Link>
        <Link to="/projects/:projectId/tasks" params={{ projectId }}>
          Tasks
        </Link>
      </nav>
      {children}
    </section>
  )
}
