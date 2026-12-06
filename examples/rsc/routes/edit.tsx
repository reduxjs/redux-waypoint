import type { ActionArgs, LoaderArgs, RequestMiddleware, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import { action, documentRendering, Form } from '@reduxjs/waypoint'
import { useLayoutEffect } from 'react'
import { useFormStatus } from 'react-dom'
import { useDispatch } from 'react-redux'
import { z } from 'zod'

import { editProjectDetail, readProjectDetail } from '../projects.server'
import { detailChanged } from '../store'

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
  // The project route's middleware lets only members post to its pages. While this page shows, only its form shows the
  // detail, and the page puts a saved detail in the store itself, so it doesn't refresh. The project's other pages read
  // the detail when they load.
  editDetail: action({
    input: z.object({
      detail: z.string().trim().min(1, 'Describe the project.').max(200, 'Use at most 200 characters.'),
    }),
    preserve: ['detail'],
    revalidate: false,
    handler({ detail }, { params }: ActionArgs<Module, AppStore>) {
      return { detail: editProjectDetail(params.id!, detail) }
    },
  }),
}

export function loader({ params, request, store }: LoaderArgs<Module, AppStore>) {
  const id = params.id
  if (!id) throw new Error('Expected a project ID')

  const detailLoaded = readProjectDetail(id, request).then((detail) => {
    store.dispatch(detailChanged({ id, detail }))
  })
  return { id, detailLoaded }
}

export function select(state: AppState, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.detailLoaded)
  return { id: loaderData.id, detail: state.projectDetails[loaderData.id] ?? '' }
}

/** The form resets to the detail in the store, which is still the old one. Replace it before the browser paints. */
function SavedDetail({ id, detail }: { id: string; detail: string }) {
  const dispatch = useDispatch<AppStore['dispatch']>()
  useLayoutEffect(() => {
    dispatch(detailChanged({ id, detail }))
  }, [dispatch, id, detail])

  return null
}

function SaveButton() {
  const { pending } = useFormStatus()

  return <button>{pending ? 'Saving detail…' : 'Save detail'}</button>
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
            <SaveButton />
            {result?.status === 'success' && <SavedDetail id={data.id} detail={result.data.detail} />}
            <output id="edit-result">
              {result?.status === 'invalid' && result.issues.map((issue) => issue.message).join(' ')}
              {result?.status === 'success' && 'Saved'}
              {(result?.status === 'failed' || result?.status === 'unanswered') && 'Saving failed.'}
            </output>
          </>
        )}
      </Form>
    </section>
  )
}
