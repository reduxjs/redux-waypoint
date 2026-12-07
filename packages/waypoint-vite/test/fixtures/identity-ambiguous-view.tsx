import { useRouteData } from '@reduxjs/waypoint'

type Group = typeof import('./identity-group')

/** The group and the pathless layout below it both have this pattern. */
export default function IdentityAmbiguousView() {
  const group = useRouteData<Group>('/groups/:group')

  return <p id="ambiguous-view">{group.params.group}</p>
}
