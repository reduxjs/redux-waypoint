import type { RouteProps } from '@reduxjs/waypoint'

import './page.css'

type Module = typeof import('./page')

export function loader() {
  return { title: 'Packed application' }
}

export default function Page({ data }: RouteProps<Module>) {
  return <h1>{data.title}</h1>
}
