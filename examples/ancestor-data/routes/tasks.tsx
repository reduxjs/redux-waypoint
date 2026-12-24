import type { AppState } from '../store'

import { listTasks, projectSlug } from '../projects.server'

/** The loader returns the tasks as a Promise. The page waits for them in its selector. */
export function loader({ params }: Route.LoaderArgs) {
  return { tasks: listTasks(projectSlug(params.projectId)) }
}

/**
 * `routeData` reads the project from the enclosing loader. `read` waits for this route's own tasks.
 * The star comes from Redux, so this runs again when it changes.
 */
export function select(state: AppState, { routeData, loaderData, read }: Route.SelectArgs) {
  const { project } = routeData('project').loaderData
  const tasks = read(loaderData.tasks)

  return {
    projectName: project?.name,
    starred: !!project && state.starred.includes(project.slug),
    tasks,
    remaining: tasks.filter((task) => !task.done).length,
  }
}

export default function Tasks({ data }: Route.Props) {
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
