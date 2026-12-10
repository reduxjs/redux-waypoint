import type { ErrorBoundaryProps, SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./identity-missing')
type Team = typeof import('./identity-team')

/** No enclosing route declares this pattern. */
export function select(_state: unknown, { routeData }: SelectArgs<Module>) {
  return { name: routeData<Team>('/teams/:team/elsewhere').params.team }
}

export function ErrorBoundary({ error }: ErrorBoundaryProps) {
  return <p id="missing-error">Missing error: {error.message}</p>
}

export default function IdentityMissing() {
  return <p id="missing">Unreachable</p>
}
