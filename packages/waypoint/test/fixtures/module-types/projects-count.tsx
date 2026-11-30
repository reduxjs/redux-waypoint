import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./projects-count')

export function select(state: { projects: readonly string[] }, { params }: SelectArgs<Module>) {
  return { total: state.projects.length, heading: params.category ?? 'Projects' }
}

export default function ProjectsCount({ data }: RouteProps<Module>) {
  return (
    <p>
      {data.heading}: {data.total}
    </p>
  )
}
