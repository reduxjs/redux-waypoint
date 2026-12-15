import type { ActionArgs, FormResult, LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { action, Form, Link, response } from '@reduxjs/waypoint'
import { useState } from 'react'
import { useFormStatus } from 'react-dom'

import { ActionControls } from '../action-controls'
import { readProject, updateProject } from '../projects.server'

type Module = typeof import('./project')

function projectId(id: string | undefined) {
  if (!id) throw new Error('Missing project ID')

  return id
}

export const actions = {
  /** The default: after a success, the page refreshes so it shows the new name. */
  rename: action({
    preserve: ['name'],
    handler(input: { name: string }, { params }: ActionArgs<AppStore>) {
      const name = typeof input?.name === 'string' ? input.name.trim() : ''
      if (!name || name.length > 40) {
        const message = name ? 'Use at most 40 characters.' : 'Enter a name.'
        return response({ issues: [{ path: ['name'], message }] }, { status: 'unprocessable_content' })
      }

      updateProject(projectId(params.id), { name })
      return { name }
    },
  }),
  /** The submit button that sends the form names the status. */
  setStatus: action({
    handler(input: { status: 'active' | 'paused' }, { params }: ActionArgs<AppStore>) {
      const status = input?.status
      if (status !== 'active' && status !== 'paused') {
        return response({ issues: [{ path: ['status'], message: 'Choose a status.' }] }, { status: 422 })
      }

      updateProject(projectId(params.id), { status })
      return { status }
    },
  }),
  /** The form shows the logged entry itself, so the action declines the refresh. */
  logProgress: action({
    preserve: ['entry'],
    revalidate: false,
    handler(input: { entry: string }, { params }: ActionArgs<AppStore>) {
      const entry = typeof input?.entry === 'string' ? input.entry.trim() : ''
      if (!entry || entry.length > 120) {
        return response({ issues: [{ path: ['entry'], message: 'Describe the progress.' }] }, { status: 422 })
      }

      updateProject(projectId(params.id), { latestProgress: entry })
      return { entry }
    },
  }),
  /** Archiving answers with a redirect to the archive. */
  archive: action({
    handler(_input, { request }: ActionArgs<AppStore>) {
      return Response.redirect(new URL('/archived', request.url), 303)
    },
  }),
}

export function loader({ params }: LoaderArgs) {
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
      {(result) => {
        const name = result?.field('name')

        return (
          <>
            <label>
              New name
              <input
                name="name"
                defaultValue={name?.value ?? ''}
                aria-invalid={!!name?.error}
                aria-describedby={name?.error ? 'rename-result' : undefined}
              />
            </label>
            <SubmitButton label="Rename" pendingLabel="Renaming…" />
            <output id="rename-result">{name?.error ?? describe(result, ({ name }) => `Renamed to ${name}`)}</output>
          </>
        )
      }}
    </Form>
  )
}

/** One mounted form submits the same fields to two actions with different preserve lists. */
function SwitchingForm({ actions }: { actions: ProjectActions }) {
  const [logging, setLogging] = useState(false)
  const [initialRename] = useState(() => actions.rename)

  return (
    <section>
      <button onClick={() => setLogging(!logging)}>{logging ? 'Switch to rename' : 'Switch to logging'}</button>
      <Form
        action={logging ? actions.logProgress : actions.rename}
        onResult={(result) => {
          if (!logging) return globalThis.observeFormResult?.(result)
        }}
      >
        {(result) => {
          const name = result?.field('name')
          const entry = result?.field('entry')

          return (
            <>
              <input aria-label="Draft name" name="name" defaultValue={name?.value ?? ''} />
              <input aria-label="Draft entry" name="entry" defaultValue={entry?.value ?? ''} />
              <SubmitButton label="Submit draft" pendingLabel="Submitting draft…" />
              <button type="reset">Reset draft</button>
              <output id="draft-result" data-rebound={initialRename !== actions.rename}>
                {JSON.stringify({ result, name, entry })}
              </output>
            </>
          )
        }}
      </Form>
    </section>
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
      <SwitchingForm actions={actions} />
      <ActionControls actions={actions} />
      {children}
    </article>
  )
}
