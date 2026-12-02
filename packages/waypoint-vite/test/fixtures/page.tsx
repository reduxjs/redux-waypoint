import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

import './page.css'

type Module = typeof import('./page')

export function loader() {
  return { name: Promise.resolve('Packed application') }
}

export function select(_state: unknown, { loaderData, read }: SelectArgs<Module>) {
  return { title: read(loaderData.name) }
}

export default function Page({ data }: RouteProps<Module>) {
  return (
    <main>
      <h1>{data.title}</h1>
      <Link to="/">Home</Link>
    </main>
  )
}
