import type { ActionArgs, ErrorProps, LoaderArgs, RequestMiddleware, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore, Update } from '../store'

import { action } from '@reduxjs/waypoint'
import { Suspense, use, useActionState, useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'
import { z } from 'zod'

import { loadProject, renameProject } from '../projects.server'
import { currentUser } from '../session'
import { applyUpdate, rename } from '../store'

type Module = typeof import('./project')

/** Anyone can read a project, but only its members can change it. Anonymous visitors sign in first. */
const membersChange: RequestMiddleware<Module> = ({ request, params, context }) => {
  if (request.method !== 'POST') return

  const user = context.get(currentUser)
  if (!user) {
    const { pathname, search } = new URL(request.url)
    const signIn = new URL('/sign-in', request.url)
    signIn.searchParams.set('next', pathname + search)

    return Response.redirect(signIn, 303)
  }

  if (!params.id || !user.projects.includes(params.id)) {
    return new Response('Only project members can change this project.', { status: 403 })
  }
}

export const middleware: RequestMiddleware<Module>[] = [membersChange]

export const actions = {
  rename: action({
    input: z.object({ name: z.string().trim().min(1, 'Enter a project name.').max(40, 'Use at most 40 characters.') }),
    handler({ name }, { params }: ActionArgs<Module, AppStore>) {
      // The middleware has already checked that the user is a member of this project.
      return { name: renameProject(params.id!, name) }
    },
  }),
}

export function loader(args: LoaderArgs<Module, AppStore>) {
  return loadProject(args)
}

export function select(state: AppState, { loaderData }: SelectArgs<Module>) {
  return { id: loaderData.id, name: loaderData.name, title: state.project.title }
}

export function Pending() {
  return <p id="project-pending">Loading project details</p>
}

export function Error({ retry }: ErrorProps) {
  return (
    <section role="alert">
      <p id="project-error">Project unavailable</p>
      {retry && <button onClick={retry}>Retry project</button>}
    </section>
  )
}

function DeferredUpdate({ promise }: { promise: Promise<Update> }) {
  const update = use(promise)
  const dispatch = useDispatch<AppStore['dispatch']>()
  useEffect(() => {
    dispatch(applyUpdate(update))
  }, [dispatch, update])
  return <p id="deferred">{update.description}</p>
}

type RenameProject = RouteProps<Module>['actions']['rename']

/**
 * Rename the project on the server. React runs the form action in a transition, so `renaming` stays true until the
 * refreshed page shows the new name.
 */
function RenameForm({ rename, disabled }: { rename: RenameProject; disabled: boolean }) {
  const [message, submit, renaming] = useActionState(async (_previous: string, form: FormData) => {
    // A rejection means no answer arrived, such as after a network failure. The rename may still have happened.
    const result = await rename({ name: String(form.get('name') ?? '') }).catch(() => null)

    switch (result?.status) {
      case 'success':
        return `Renamed to ${result.data.name}`
      case 'invalid':
        return result.issues.map((issue) => issue.message).join(' ')
      case 'redirect':
        // Waypoint is already navigating to the sign-in page.
        return ''
      default:
        return result?.code === 403 ? 'Only project members can rename it.' : 'Rename failed.'
    }
  }, '')

  return (
    <form id="rename" action={submit}>
      <label>
        New name <input name="name" />
      </label>
      <button disabled={disabled || renaming}>{renaming ? 'Renaming…' : 'Rename'}</button>
      <output id="rename-result">{message}</output>
    </form>
  )
}

export default function Project({ data, loaderData, actions, children }: RouteProps<Module>) {
  const dispatch = useDispatch<AppStore['dispatch']>()
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => setHydrated(true), [])

  return (
    <article id="project">
      <h1>Project details for {data.id}</h1>
      <p id="project-name">{data.name}</p>
      <RenameForm rename={actions.rename} disabled={!hydrated} />
      <p id="selected">{data.title}</p>
      <button id="increment" disabled={!hydrated} onClick={() => dispatch(rename(`Local ${data.id}`))}>
        Rename locally
      </button>
      {children}
      <Suspense fallback={<p id="update-pending">Loading update</p>}>
        <DeferredUpdate promise={loaderData.update} />
      </Suspense>
    </article>
  )
}
