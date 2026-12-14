import type { ComponentLoaderArgs, ComponentProps } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

import { readProject } from '../projects.server'

type Module = typeof import('./ProjectStatus')
type Inputs = { project: string }

export async function loader({ props }: ComponentLoaderArgs<Inputs>) {
  if (typeof props.project !== 'string' || !/^[\w-]+$/.test(props.project)) throw new Error('Invalid project ID')

  return { status: await readProject(props.project, 'status') }
}

export function Pending() {
  return <p id="status-pending">Loading status</p>
}

/** A managed component with a loader of its own, around the content its caller passes. */
export default function ProjectStatus({ data, children }: ComponentProps<Module, Inputs> & { children: ReactNode }) {
  return (
    <section aria-label="Status">
      <p id="status">{data.status}</p>
      {children}
    </section>
  )
}
