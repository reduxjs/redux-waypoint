import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import { readProject } from './project-records.server'

type Module = typeof import('./parent-project')

export function loader({ params }: LoaderArgs<Module>) {
  return readProject(Number(params.id))
}

export function select(state: { title: string }, { loaderData }: SelectArgs<Module>) {
  return { name: loaderData.name, title: state.title }
}

export default function ParentProject({ data, children }: RouteProps<Module>) {
  return (
    <article>
      <h1>{data.name}</h1>
      {children}
    </article>
  )
}
