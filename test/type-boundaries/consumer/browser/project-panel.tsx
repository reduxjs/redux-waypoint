import type { ComponentProps } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

type Module = typeof import('./project-panel')

export function Pending() {
  return <p>Loading the panel</p>
}

/** The title is the panel's only input. Its caller's children reach the view. */
export default function ProjectPanel({
  title,
  children,
}: ComponentProps<Module, { title: string }> & { children: ReactNode }) {
  return <section aria-label={title}>{children}</section>
}
