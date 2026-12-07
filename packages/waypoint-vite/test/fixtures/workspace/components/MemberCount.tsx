import type { ComponentProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState } from '../store'

import { projectsApi } from '../projects-api'

type Module = typeof import('./MemberCount')
type Inputs = { projectId: string }

/** Without a loader, the count reads the members that whichever component loaded them left in the store. */
export function select(state: AppState, { props }: SelectArgs<Module, Inputs>) {
  const result = projectsApi.endpoints.getProjectMembers.select(props.projectId)(state)

  return { count: result.data?.members.length ?? 0 }
}

export default function MemberCount({ projectId, data }: ComponentProps<Module, Inputs>) {
  return <p>{`${projectId} has ${data.count} members`}</p>
}
