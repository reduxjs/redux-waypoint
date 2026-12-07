import type {
  ActionArgs,
  ErrorProps,
  FormResult,
  LoaderArgs,
  RequestMiddleware,
  RouteProps,
  SelectArgs,
} from '@reduxjs/waypoint'

import type { AppState, AppStore, Update } from '../store'

import { action, Form } from '@reduxjs/waypoint'
import { Suspense, use, useEffect, useState, useTransition } from 'react'
import { useFormStatus } from 'react-dom'
import { useDispatch } from 'react-redux'
import { z } from 'zod'

import { loadProject, renameProject, setProjectStatus } from '../projects.server'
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

  if (!user.projects.includes(params.id)) {
    return new Response('Only project members can change this project.', { status: 403 })
  }
}

export const middleware: RequestMiddleware<Module>[] = [membersChange]

/** The routes below a project read its ID and the project the members page compares it with. */
export const params = z.object({ id: z.string() })
export const search = z.object({ compare: z.string().optional() })

export const actions = {
  rename: action({
    input: z.object({ name: z.string().trim().min(1, 'Enter a project name.').max(40, 'Use at most 40 characters.') }),
    // After an invalid submission, the form shows the name that was sent so the visitor can correct it.
    preserve: ['name'],
    handler({ name }, { params }: ActionArgs<Module, AppStore>) {
      // The middleware has already checked that the user is a member of this project.
      return { name: renameProject(params.id, name) }
    },
  }),
  // The submit button that sends the form names the status.
  setStatus: action({
    input: z.object({ status: z.enum(['active', 'paused'], 'Choose a status.') }),
    handler({ status }, { params }: ActionArgs<Module, AppStore>) {
      return { status: setProjectStatus(params.id, status) }
    },
  }),
}

export function loader(args: LoaderArgs<Module, AppStore>) {
  return loadProject(args)
}

export function select(state: AppState, { loaderData }: SelectArgs<Module>) {
  return { id: loaderData.id, name: loaderData.name, status: loaderData.status, title: state.project.title }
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

type ProjectActions = RouteProps<Module>['actions']

type SubmitButtonProps = { label: string; pendingLabel: string; name?: string; value?: string }

/**
 * React reports the form's submission as pending until its answer arrives and, after a success, until a page requested
 * after the answer commits or a refresh for it fails.
 */
function SubmitButton({ label, pendingLabel, ...button }: SubmitButtonProps) {
  const { pending } = useFormStatus()

  return <button {...button}>{pending ? pendingLabel : label}</button>
}

type Messages<Data> = { succeeded(data: Data): string; denied: string; failed: string }

/**
 * Describe a Form's last answer. Without JavaScript, a denial shows the server's page instead, so only the browser
 * shows these.
 */
function describe<Data>(result: FormResult<Data> | null, messages: Messages<Data>) {
  switch (result?.status) {
    case 'success':
      return messages.succeeded(result.data)
    case 'invalid':
      return result.issues.map((issue) => issue.message).join(' ')
    case 'failed':
      return result.code === 403 ? messages.denied : messages.failed
    case 'unanswered':
      // The change may have happened anyway. The Form never sends it again.
      return messages.failed
    default:
      // A redirect is already navigating, for example to the sign-in page.
      return ''
  }
}

/**
 * Rename the project. The same form posts to the server before hydration and without JavaScript. After an invalid
 * submission, the field shows what was sent.
 */
function RenameForm({ rename }: { rename: ProjectActions['rename'] }) {
  return (
    <Form action={rename} id="rename">
      {(result) => (
        <>
          <label>
            New name{' '}
            <input name="name" defaultValue={result?.status === 'invalid' ? String(result.values.name ?? '') : ''} />
          </label>
          <SubmitButton label="Rename" pendingLabel="Renaming…" />
          <output id="rename-result">
            {describe(result, {
              succeeded: ({ name }) => `Renamed to ${name}`,
              denied: 'Only project members can rename it.',
              failed: 'Rename failed.',
            })}
          </output>
        </>
      )}
    </Form>
  )
}

/** A second action on the same page. The submit button's name and value choose the status. */
function StatusForm({ setStatus }: { setStatus: ProjectActions['setStatus'] }) {
  return (
    <Form action={setStatus} id="status">
      {(result) => (
        <>
          <SubmitButton name="status" value="active" label="Mark active" pendingLabel="Saving…" />
          <SubmitButton name="status" value="paused" label="Pause" pendingLabel="Saving…" />
          <output id="status-result">
            {describe(result, {
              succeeded: ({ status }) => `Marked ${status}`,
              denied: 'Only project members can set its status.',
              failed: 'Status change failed.',
            })}
          </output>
        </>
      )}
    </Form>
  )
}

/** A route component can also call an action directly, outside any form. This button needs JavaScript. */
function RestoreName({ id, rename, disabled }: { id: string; rename: ProjectActions['rename']; disabled: boolean }) {
  const [restoring, startRestoring] = useTransition()

  function restore() {
    // A rejection means no answer arrived. The name may have changed anyway.
    startRestoring(() =>
      rename({ name: `Project ${id}` }).then(
        () => {},
        () => {},
      ),
    )
  }

  return (
    <button id="restore-name" type="button" disabled={disabled || restoring} onClick={restore}>
      Restore name
    </button>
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
      <p id="project-status">Status: {data.status}</p>
      <RenameForm rename={actions.rename} />
      <RestoreName id={data.id} rename={actions.rename} disabled={!hydrated} />
      <StatusForm setStatus={actions.setStatus} />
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
