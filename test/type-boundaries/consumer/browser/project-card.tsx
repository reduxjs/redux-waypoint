import type { ComponentProps, LoaderArgs, SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./project-card')
type Inputs = { projectId: string }

export function loader({ props }: LoaderArgs<Module, unknown, Inputs>) {
  return { title: Promise.resolve(props.projectId), count: 1 }
}

export function select(_state: unknown, { props, loaderData, read }: SelectArgs<Module, Inputs>) {
  return { heading: props.projectId + read(loaderData.title), count: loaderData.count }
}

export default function ProjectCard({ projectId, data, loaderData }: ComponentProps<Module, Inputs>) {
  return (
    <p title={projectId}>
      {data.heading} {data.count.toFixed()} {typeof loaderData.title.then}
    </p>
  )
}
