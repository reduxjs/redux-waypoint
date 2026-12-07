import { useRouteData } from '@reduxjs/waypoint'

type Team = typeof import('./identity-team')

/** No enclosing route declares this pattern. */
export default function IdentityMissingView() {
  const route = useRouteData<Team>('/teams/:team/elsewhere')

  return <p id="missing-view">{route.data.name}</p>
}
