import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

import ProjectBadge from '../components/ProjectBadge'
import { readTitle } from './title.server'
import './page.css'

type Module = typeof import('./index')

export function loader() {
  return { name: Promise.resolve(readTitle()) }
}

export function select(_state: unknown, { loaderData, read }: SelectArgs<Module>) {
  return { title: read(loaderData.name) }
}

export default function Page({ data }: RouteProps<Module>) {
  return (
    <main>
      <h1>{data.title}</h1>
      <Link to="/">Home</Link>
      <ProjectBadge projectId="42" />
    </main>
  )
}
