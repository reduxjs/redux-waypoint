import type { SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./identity-ambiguous')
type Group = typeof import('./identity-group')

/** The group and the pathless layout below it both have this pattern. */
export function select(_state: unknown, { routeData }: SelectArgs<Module>) {
  return { group: routeData<Group>('/groups/:group').params.group }
}

export default function IdentityAmbiguous() {
  return <p id="ambiguous">Unreachable</p>
}
