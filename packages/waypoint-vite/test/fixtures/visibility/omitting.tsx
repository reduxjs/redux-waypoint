import type { RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./omitting')

/** This layout never renders its matched child. */
export default function Omitting(_props: RouteProps<Module>) {
  return <h1>Child omitted</h1>
}
