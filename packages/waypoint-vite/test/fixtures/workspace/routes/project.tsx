import type { ActionArgs, FormResult, LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { action, Form, Link } from '@reduxjs/waypoint'
import { useFormStatus } from 'react-dom'
import * as v from 'valibot'

import { readProject, updateProject } from '../projects.server'

type Module = typeof import('./project')

function projectId(id: string | undefined) {
  if (!id) throw new Error('Missing project ID')

  return id
}

export const actions = {
  /** The default: after a success, the page refreshes so it shows the new name. */
  rename: action({
    input: v.object({
      name: v.pipe(
        v.string(),
        v.trim(),
        v.minLength(1, 'Enter a name.'),
        v.maxLength(40, 'Use at most 40 characters.'),
      ),
    }),
    // After an invalid submission, the form shows the name that was sent so the user can correct it.
    preserve: ['name'],
    handler({ name }, { params }: ActionArgs<Module, AppStore>) {
      updateProject(projectId(params.id), { name })
      return { name }
    },
  }),
  /** The submit button that sends the form names the status. */
  setStatus: action({
    input: v.object({ status: v.picklist(['active', 'paused'], 'Choose a status.') }),
    handler({ status }, { params }: ActionArgs<Module, AppStore>) {
      updateProject(projectId(params.id), { status })
      return { status }
    },
  }),
  /** The form shows the logged entry itself, so the action declines the refresh. */
  logProgress: action({
    input: v.object({
      entry: v.pipe(v.string(), v.trim(), v.minLength(1, 'Describe the progress.'), v.maxLength(120)),
    }),
    preserve: ['entry'],
    revalidate: false,
    handler({ entry }, { params }: ActionArgs<Module, AppStore>) {
      updateProject(projectId(params.id), { latestProgress: entry })
      return { entry }
    },
  }),
  /** Archiving answers with a redirect to the archive. */
  archive: action({
    handler(_input, { request }: ActionArgs<Module, AppStore>) {
      return Response.redirect(new URL('/archived', request.url), 303)
    },
  }),
}

export function loader({ params }: LoaderArgs<Module>) {
  return readProject(projectId(params.id))
}

export function select(_state: unknown, { params, loaderData }: SelectArgs<Module>) {
  return { id: projectId(params.id), ...loaderData }
}

type SubmitButtonProps = { label: string; pendingLabel: string; name?: string; value?: string }

/**
 * React reports the form's submission as pending until its answer arrives and, after a success, until a page requested
 * after the answer commits or a refresh for it fails.
 */
function SubmitButton({ label, pendingLabel, ...button }: SubmitButtonProps) {
  const { pending } = useFormStatus()

  return <button {...button}>{pending ? pendingLabel : label}</button>
}

/** Describe each kind of answer differently, so a test can tell which one the Form received. */
function describe<Data>(result: FormResult<Data> | null, succeeded: (data: Data) => string) {
  switch (result?.status) {
    case 'success':
      return succeeded(result.data)
    case 'invalid':
      return result.issues.map((issue) => issue.message).join(' ')
    case 'failed':
      return `Failed with status ${result.code}.`
    case 'unanswered':
      // The action may have run anyway. The Form never sends it again.
      return 'No answer arrived.'
    default:
      return ''
  }
}

type ProjectActions = RouteProps<Module>['actions']

// Browser tests can observe the submitting Form's callback after the route unmounts.
declare global {
  var observeFormResult: ((result: FormResult<unknown>) => void | Promise<void>) | undefined
}

function RenameForm({ rename }: { rename: ProjectActions['rename'] }) {
  return (
    <Form action={rename} onResult={(result) => globalThis.observeFormResult?.(result)}>
      {(result) => (
        <>
          <label>
            New name <input name="name" defaultValue={result?.status === 'invalid' ? (result.values.name ?? '') : ''} />
          </label>
          <SubmitButton label="Rename" pendingLabel="Renaming…" />
          <output id="rename-result">{describe(result, ({ name }) => `Renamed to ${name}`)}</output>
        </>
      )}
    </Form>
  )
}

function StatusForm({ setStatus }: { setStatus: ProjectActions['setStatus'] }) {
  return (
    <Form action={setStatus}>
      {(result) => (
        <>
          {result?.status === 'success' && result.data.status === 'active' ? null : (
            <SubmitButton name="status" value="active" label="Mark active" pendingLabel="Saving…" />
          )}
          <SubmitButton name="status" value="paused" label="Pause" pendingLabel="Saving…" />
          <output id="status-result">{describe(result, ({ status }) => `Marked ${status}`)}</output>
        </>
      )}
    </Form>
  )
}

/** The field starts empty after every answer but an invalid one, so it never offers to send a lost entry again. */
function ProgressForm({ logProgress }: { logProgress: ProjectActions['logProgress'] }) {
  return (
    <Form action={logProgress}>
      {(result) => (
        <>
          <label>
            Progress{' '}
            <input name="entry" defaultValue={result?.status === 'invalid' ? (result.values.entry ?? '') : ''} />
          </label>
          <SubmitButton label="Log progress" pendingLabel="Logging…" />
          <output id="progress-result">{describe(result, ({ entry }) => `Logged “${entry}”`)}</output>
        </>
      )}
    </Form>
  )
}

export default function Project({ data, actions, children }: RouteProps<Module>) {
  return (
    <article id="project">
      <h1>Project {data.id}</h1>
      <p id="project-name">{data.name}</p>
      <p id="project-status">Status: {data.status}</p>
      <p id="project-progress">Latest progress: {data.latestProgress ?? 'none'}</p>
      <nav aria-label="Project pages">
        <Link to="/projects/:id/activity" params={{ id: data.id }}>
          Activity
        </Link>
      </nav>
      <RenameForm rename={actions.rename} />
      <StatusForm setStatus={actions.setStatus} />
      <ProgressForm logProgress={actions.logProgress} />
      <Form action={actions.archive} onResult={(result) => globalThis.observeFormResult?.(result)}>
        <button>Archive</button>
      </Form>
      {children}
    </article>
  )
}
