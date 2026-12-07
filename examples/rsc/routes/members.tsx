import type { LoaderArgs, RequestMiddleware, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import { Link } from '@reduxjs/waypoint'
import { useState } from 'react'

import ProjectMembers from '../components/ProjectMembers'
import { projectsApi } from '../projects-api'
import { currentUser, projectMember } from '../session'

type Module = typeof import('./members')

/** Send anonymous visitors to sign in and deny everyone outside the project. The loader starts only after this. */
const requireMember: RequestMiddleware<Module> = ({ request, params, context }) => {
  const user = context.get(currentUser)

  if (!user) {
    const { pathname, search } = new URL(request.url)
    const signIn = new URL('/sign-in', request.url)
    signIn.searchParams.set('next', pathname + search)

    return Response.redirect(signIn, 303)
  }

  const { id } = params
  if (!id || !user.projects.includes(id)) {
    return new Response('Only project members can see this page.', { status: 403 })
  }

  context.set(projectMember, { user, projectId: id })
}

export const middleware: RequestMiddleware<Module>[] = [requireMember]

export function loader({ context, store }: LoaderArgs<Module, AppStore>) {
  const { user, projectId } = context.get(projectMember)

  const request = store.dispatch(projectsApi.endpoints.getProjectMembers.initiate(projectId))
  return { projectId, viewer: user.name, projects: user.projects, membersLoaded: request.then(() => {}) }
}

export function select(state: AppState, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.membersLoaded)
  const result = projectsApi.endpoints.getProjectMembers.select(loaderData.projectId)(state)

  return {
    projectId: loaderData.projectId,
    viewer: loaderData.viewer,
    projects: loaderData.projects,
    members: result.data?.members,
  }
}

/**
 * Show the members of another project beside this one. The page renders the project named by `?compare=`, and the
 * browser loads any project the viewer picks afterward.
 */
function Comparison({ projects, initial }: { projects: readonly string[]; initial: string }) {
  const [compared, setCompared] = useState(initial)

  return (
    <section aria-label="Comparison">
      <p>
        Compare with{' '}
        {['', ...projects].map((project) => (
          <button key={project} aria-pressed={compared === project} onClick={() => setCompared(project)}>
            {project || 'No project'}
          </button>
        ))}
      </p>
      {compared && <ProjectMembers projectId={compared} />}
    </section>
  )
}

export default function Members({ data, search }: RouteProps<Module>) {
  const compare = typeof search.compare === 'string' ? search.compare : ''

  return (
    <section aria-label="Project members">
      <h2>Members of {data.projectId}</h2>
      <p id="viewer">
        Signed in as {data.viewer}. <a href="/sign-in?as=">Sign out</a>
      </p>
      {data.members ? (
        <ul id="members">
          {data.members.map((member) => (
            <li key={member}>{member}</li>
          ))}
        </ul>
      ) : (
        <p id="members-failed">Members unavailable</p>
      )}
      <Comparison key={data.projectId} projects={data.projects} initial={compare} />
      <nav aria-label="Members by project">
        <Link to="/projects/alpha/members">Alpha members</Link>
        {' · '}
        <Link to="/projects/beta/members">Beta members</Link>
        {' · '}
        <Link to="/projects/gamma/members">Gamma members</Link>
      </nav>
    </section>
  )
}
