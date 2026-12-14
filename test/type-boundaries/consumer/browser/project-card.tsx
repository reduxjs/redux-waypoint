import type { ComponentLoaderArgs, ComponentProps, SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./project-card')

interface Options {
  labels?: readonly string[]
}

interface Inputs {
  projectId: string
  options?: Options | undefined
}

export function loader({ props }: ComponentLoaderArgs<Inputs>) {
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
