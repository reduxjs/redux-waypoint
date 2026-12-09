import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState } from '../store'

import { listTasks } from '../projects.server'

type Module = typeof import('./tasks')
type Project = typeof import('./project')

// The loader validates `:projectId` with the project's schema, so it receives the same lowercase slug.
export { params } from './project'

/** The loader returns the tasks as a Promise. The page waits for them in its selector. */
export function loader({ params }: LoaderArgs<Module>) {
  return { tasks: listTasks(params.projectId) }
}

/**
 * `routeData` reads the enclosing project route: its validated `params` and its loader's data. `read` waits for this
 * route's own tasks. The star comes from Redux, so this runs again when it changes.
 */
export function select(state: AppState, { routeData, loaderData, read }: SelectArgs<Module>) {
  const project = routeData<Project>('/projects/:projectId')
  const tasks = read(loaderData.tasks)

  return {
    projectName: project.loaderData.project?.name,
    starred: state.starred.includes(project.params.projectId),
    tasks,
    remaining: tasks.filter((task) => !task.done).length,
  }
}

export default function Tasks({ data }: RouteProps<Module>) {
  return (
    <>
      <p>
        {data.remaining} of {data.tasks.length} tasks left in {data.projectName}.{' '}
        {data.starred ? 'You starred this project.' : 'Star the project to keep track of it.'}
      </p>
      <ul>
        {data.tasks.map((task) => (
          <li key={task.id} className={task.done ? 'done' : undefined}>
            {task.title}
          </li>
        ))}
      </ul>
    </>
  )
}
