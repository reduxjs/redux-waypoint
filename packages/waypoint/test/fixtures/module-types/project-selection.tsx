import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./project-selection')

export function loader({ params }: LoaderArgs<Module>) {
  const project = Promise.resolve({ name: params.projectId ?? 'Home' })
  const activity = Promise.resolve(['Created project'])
  return { project, activity, deferred: { activity } }
}

export function select(state: { showActivity: boolean }, { loaderData, read }: SelectArgs<Module>) {
  return {
    heading: read(loaderData.project).name,
    activity: state.showActivity ? loaderData.activity : ['Activity hidden'],
    deferred: loaderData.deferred,
  }
}

export default function ProjectSelection({ data }: RouteProps<Module>) {
  return (
    <h1>
      {data.heading} ({data.activity.length})
    </h1>
  )
}
