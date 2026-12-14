import type { ComponentLoaderArgs, ComponentProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore, State } from '../../query-store'

import { projectsApi } from '../../query-store'

type Module = typeof import('./ProjectSummary')
type Inputs = { projectId: string }

export function loader({ props, store }: ComponentLoaderArgs<Inputs, AppStore>) {
  if (typeof props.projectId !== 'string' || !props.projectId) throw new Error('Invalid project ID')

  // A failure's message can hold server details. The browser receives only that the component failed.
  if (props.projectId === 'private') throw new Error('private summary failure')

  const summary = store.dispatch(projectsApi.endpoints.getSummary.initiate(props.projectId))

  return { summaryLoaded: summary.then(() => {}) }
}

export function select(state: State, { props, loaderData, read }: SelectArgs<Module, Inputs>) {
  read(loaderData.summaryLoaded)

  return { openTasks: projectsApi.endpoints.getSummary.select(props.projectId)(state).data?.openTasks }
}

export default function ProjectSummary({ projectId, data }: ComponentProps<Module, Inputs>) {
  return <p>{`Project ${projectId} has ${data.openTasks} open tasks`}</p>
}
