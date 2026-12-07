import type { ComponentProps, ErrorProps, LoaderArgs, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import { Link } from '@reduxjs/waypoint'
import { z } from 'zod'

import { projectsApi } from '../projects-api'
import { currentUser } from '../session'
import MemberCount from './MemberCount'

type Module = typeof import('./ProjectMembers')
type Inputs = { projectId: string }

/**
 * The browser can load this component for props the page didn't render, such as a project the viewer picks. The
 * schema admits only a project ID, and the loader runs only for props that pass it.
 */
export const props = z.strictObject({ projectId: z.string() })

export function loader({ props, context, store }: LoaderArgs<Module, AppStore, Inputs>) {
  // The browser chooses the props and the page they load under, so check the viewer here. A route's middleware only
  // checked the route's own project.
  const user = context.get(currentUser)
  if (!user?.projects.includes(props.projectId)) {
    throw new globalThis.Error(`Only members of ${props.projectId} can see its members.`)
  }

  const request = store.dispatch(projectsApi.endpoints.getProjectMembers.initiate(props.projectId))

  // Unwrapping rejects the field when the query fails, so this component shows its Error with a retry.
  return { membersLoaded: request.unwrap().then(() => {}) }
}

export function select(state: AppState, { props, loaderData, read }: SelectArgs<Module, Inputs>) {
  read(loaderData.membersLoaded)
  const result = projectsApi.endpoints.getProjectMembers.select(props.projectId)(state)

  return { members: result.data?.members ?? [] }
}

export function Pending({ projectId }: Inputs) {
  return <p role="status">Loading members of {projectId}…</p>
}

export function Error({ projectId, retry }: Inputs & ErrorProps) {
  return (
    <p role="alert">
      Members of {projectId} are unavailable.
      {retry && <button onClick={retry}>Retry members of {projectId}</button>}
    </p>
  )
}

/** A relative link resolves from the route that renders this component, so it keeps the page and names the project. */
export default function ProjectMembers({ projectId, data }: ComponentProps<Module, Inputs>) {
  return (
    <>
      <ul aria-label={`Members of ${projectId}`}>
        {data.members.map((member) => (
          <li key={member}>{member}</li>
        ))}
      </ul>
      <MemberCount projectId={projectId} />
      <Link to="." search={{ compare: projectId }}>
        Link to this comparison
      </Link>
    </>
  )
}
