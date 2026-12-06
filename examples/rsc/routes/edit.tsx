import type { ActionArgs, LoaderArgs, RequestMiddleware, RouteProps } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { action, documentRendering, Form } from '@reduxjs/waypoint'
import { z } from 'zod'

import { editProjectDetail, readProjectDetail } from '../projects.server'

type Module = typeof import('./edit')

/**
 * Members can edit a project's detail without JavaScript, so this page's documents arrive with all of their content in
 * place. Other project pages stream.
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
}

export function loader({ params, request }: LoaderArgs<Module>) {
  if (!params.id) throw new Error('Expected a project ID')
  return { detail: readProjectDetail(params.id, request) }
}

export default function Edit({ data, actions }: RouteProps<Module>) {
  return (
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
  )
}
