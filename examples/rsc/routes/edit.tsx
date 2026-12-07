import type { ActionArgs, LoaderArgs, RequestMiddleware, RouteProps } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { action, documentRendering, Form } from '@reduxjs/waypoint'
import { useFormStatus } from 'react-dom'
import { z } from 'zod'

import { editProjectDetail, logProjectProgress, readProjectDetail } from '../projects.server'

type Module = typeof import('./edit')

/**
 * Members can edit a project's detail and log its progress without JavaScript, so this page's documents arrive with all
 * of their content in place. Other project pages stream.
 */
const completeDocument: RequestMiddleware<Module> = ({ context }) => {
  context.set(documentRendering, 'complete')
}

export const middleware: RequestMiddleware<Module>[] = [completeDocument]

export const actions = {
  // The project route's middleware lets only members post to its pages.
  editDetail: action({
    input: z.object({
      detail: z.string().trim().min(1, 'Describe the project.').max(200, 'Use at most 200 characters.'),
    }),
    preserve: ['detail'],
    handler({ detail }, { params }: ActionArgs<Module, AppStore>) {
      return { detail: editProjectDetail(params.id!, detail) }
    },
  }),
  // This page shows the detail, so a saved detail refreshes it. It shows only the answer to logged progress, not the
  // log, so logging doesn't refresh it. The activity page reads the log when it loads.
  logProgress: action({
    input: z.object({
      entry: z.string().trim().min(1, 'Describe the progress.').max(120, 'Use at most 120 characters.'),
    }),
    preserve: ['entry'],
    revalidate: false,
    handler({ entry }, { params }: ActionArgs<Module, AppStore>) {
      return { entry: logProjectProgress(params.id!, entry) }
    },
  }),
}

export function loader({ params, request }: LoaderArgs<Module>) {
  if (!params.id) throw new Error('Expected a project ID')
  return { detail: readProjectDetail(params.id, request) }
}

type ProgressFormProps = { logProgress: RouteProps<Module>['actions']['logProgress'] }

function LogButton() {
  const { pending } = useFormStatus()

  return <button>{pending ? 'Logging…' : 'Log progress'}</button>
}

/**
 * The field starts empty after each result but an invalid one. The server may have logged an entry whose answer never
 * arrived, so the field doesn't offer to send it again.
 */
function ProgressForm({ logProgress }: ProgressFormProps) {
  return (
    <section aria-label="Log progress">
      <h2>Log progress</h2>
      <Form action={logProgress} id="log-progress">
        {(result) => (
          <>
            <label>
              Progress{' '}
              <input
                name="entry"
                defaultValue={result?.status === 'invalid' ? String(result.values.entry ?? '') : ''}
              />
            </label>
            <LogButton />
            <output id="progress-result">
              {result?.status === 'invalid' && result.issues.map((issue) => issue.message).join(' ')}
              {result?.status === 'success' && `Logged “${result.data.entry}”`}
              {(result?.status === 'failed' || result?.status === 'unanswered') && 'Logging failed.'}
            </output>
          </>
        )}
      </Form>
    </section>
  )
}

export default function Edit({ data, actions }: RouteProps<Module>) {
  return (
    <>
      <section aria-label="Edit detail">
        <h2>Edit detail</h2>
        <Form action={actions.editDetail} id="edit-detail">
          {(result) => (
            <>
              <label>
                Detail{' '}
                <textarea
                  name="detail"
                  defaultValue={result?.status === 'invalid' ? String(result.values.detail ?? '') : data.detail}
                />
              </label>
              <button>Save detail</button>
              <output id="edit-result">
                {result?.status === 'invalid' && result.issues.map((issue) => issue.message).join(' ')}
                {result?.status === 'success' && 'Saved'}
                {result?.status === 'failed' && 'Saving failed.'}
              </output>
            </>
          )}
        </Form>
      </section>
      <ProgressForm logProgress={actions.logProgress} />
    </>
  )
}
