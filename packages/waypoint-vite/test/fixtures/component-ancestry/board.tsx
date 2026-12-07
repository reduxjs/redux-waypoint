import type { RouteProps } from '@reduxjs/waypoint'

/** A pathless layout shares its parent’s pattern, so a view below it can’t name the parent by its pattern. */
export default function Board({ children }: RouteProps<typeof import('./board')>) {
  return <section aria-label="Board">{children}</section>
}
