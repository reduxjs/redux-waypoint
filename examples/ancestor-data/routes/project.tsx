import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState } from '../store'

import { Link, response } from '@reduxjs/waypoint'
import { useDispatch } from 'react-redux'

import { getProject, projectSlug } from '../projects.server'
import { toggleStar } from '../store'

type Module = typeof import('./project')

export function loader({ params }: LoaderArgs<Module>) {
  const project = getProject(projectSlug(params.projectId))
  if (!project) return response({ project: null }, { status: 404 })

  return { project }
}

/**
 * The selector combines the loader's project with the browser's Redux state. It runs again when the star changes, and
 * every page inside this layout that reads the project's `data` sees the new value.
 */
export function select(state: AppState, { loaderData }: SelectArgs<Module>) {
  const { project } = loaderData
  return { ...project, starred: !!project && state.starred.includes(project.slug) }
}

export default function Project({ data, loaderData, params, children }: RouteProps<Module>) {
  const dispatch = useDispatch()

  if (!loaderData.project) {
    return (
      <p>
        There's no project named {params.projectId}. <Link to="/">See all projects</Link>
      </p>
    )
  }

  const projectId = loaderData.project.slug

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
