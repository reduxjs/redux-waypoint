import type { LoaderArgs, RequestMiddleware, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import { Link, useRouteData } from '@reduxjs/waypoint'
import { useState } from 'react'

import ProjectMembers from '../components/ProjectMembers'
import { projectsApi } from '../projects-api'
import { currentUser, projectMember } from '../session'

type Module = typeof import('./members')
type Project = typeof import('./project')

/** Send anonymous visitors to sign in and deny everyone outside the project. The loader starts only after this. */
const requireMember: RequestMiddleware<Module> = ({ request, params, context }) => {
  const user = context.get(currentUser)

  if (!user) {
    const { pathname, search } = new URL(request.url)
    const signIn = new URL('/sign-in', request.url)
    signIn.searchParams.set('next', pathname + search)

    return Response.redirect(signIn, 303)
  }

  if (!params.id || !user.projects.includes(params.id)) {
    return new Response('Only project members can see this page.', { status: 403 })
  }

  context.set(projectMember, { user, projectId: params.id })
}

export const middleware: RequestMiddleware<Module>[] = [requireMember]

export function loader({ context, store }: LoaderArgs<Module, AppStore>) {
  const { user, projectId } = context.get(projectMember)

  const request = store.dispatch(projectsApi.endpoints.getProjectMembers.initiate(projectId))
  return { viewer: user.name, projects: user.projects, membersLoaded: request.then(() => {}) }
}

export function select(state: AppState, { loaderData, read, routeData }: SelectArgs<Module>) {
  read(loaderData.membersLoaded)
  const { id } = routeData<Project>('/projects/:id').params
  const result = projectsApi.endpoints.getProjectMembers.select(id)(state)

  return { viewer: loaderData.viewer, projects: loaderData.projects, members: result.data?.members }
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

export default function Members({ data }: RouteProps<Module>) {
  // The project validated the ID and the project to compare with.
  const { params, search } = useRouteData<Project>('/projects/:id')

  return (
    <section aria-label="Project members">
      <h2>Members of {params.id}</h2>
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
      <Comparison key={params.id} projects={data.projects} initial={search.compare ?? ''} />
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
