import type { LoaderArgs, RequestMiddleware, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { User } from '../session'
import type { AppState, AppStore } from '../store'

import { createContextKey, Link } from '@reduxjs/waypoint'
import { useState } from 'react'
import * as v from 'valibot'

import ProjectMembers from '../components/ProjectMembers'
import { projectsApi } from '../projects-api'
import { currentUser } from '../session'

type Module = typeof import('./members')

/** The member that the route's middleware let in, and the project they can see. */
const projectMember = createContextKey<{ user: User; projectId: string }>('project member')

/** Only a project's members see this page. The loader starts only after this. */
const requireMember: RequestMiddleware<Module> = ({ params, context }) => {
  const user = context.get(currentUser)
  if (!user || !params.id || !user.projects.includes(params.id)) {
    return new Response('Only project members can see this page.', { status: 403 })
  }

  context.set(projectMember, { user, projectId: params.id })
}

export const middleware: RequestMiddleware<Module>[] = [requireMember]

/** The project that `?compare=` names shows beside this one. */
export const search = v.object({ compare: v.optional(v.string()) })

/** The store sends the member's credential from the request context with this query. */
export function loader({ context, store }: LoaderArgs<Module, AppStore>) {
  const { projectId } = context.get(projectMember)

  const request = store.dispatch(projectsApi.endpoints.getProjectMembers.initiate(projectId))
  return { projectId, membersLoaded: request.then(() => {}) }
}

export function select(state: AppState, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.membersLoaded)
  const result = projectsApi.endpoints.getProjectMembers.select(loaderData.projectId)(state)

  return { projectId: loaderData.projectId, members: result.data?.members }
}

/**
 * Show the members of another project beside this one. The page renders the project that `?compare=` names, and the
 * browser loads any project the user picks afterward.
 */
function Comparison({ initial }: { initial: string }) {
  const [compared, setCompared] = useState(initial)

  return (
    <section aria-label="Comparison">
      {['', 'alpha', 'beta', 'gamma'].map((project) => (
        <button key={project} aria-pressed={compared === project} onClick={() => setCompared(project)}>
          {project || 'No project'}
        </button>
      ))}
      {compared && <ProjectMembers projectId={compared} />}
    </section>
  )
}

export default function Members({ data, search }: RouteProps<Module>) {
  return (
    <section aria-label="Project members">
      <h2>Members of {data.projectId}</h2>
      <ul id="members">
        {data.members?.map((member) => (
          <li key={member}>{member}</li>
        ))}
      </ul>
      <Comparison key={data.projectId} initial={search.compare ?? ''} />
      <Link to="/projects/:id/members" params={{ id: 'beta' }}>
        Beta members
      </Link>
    </section>
  )
}
