import type { ActionCall, FormProps, FormResult, RouteProps } from '@reduxjs/waypoint'

import type { Equal, Expect } from '../assert'
import type * as ProjectModule from '../server/project'

import { Form } from '@reduxjs/waypoint'

type Actions = RouteProps<typeof ProjectModule>['actions']
type Renamed = Extract<Awaited<ReturnType<Actions['rename']>>, { status: 'success' }>['data']
type RenderRename = Extract<FormProps<Actions['rename']>['children'], (result: never) => unknown>

export type RefreshCall = Expect<
  Equal<Actions['refresh'], ActionCall<undefined | Record<string, never>, { path: string }, never>>
>

type RenameResult = FormResult<Renamed, 'name', 'name' | 'pinned'>
type RenameCallback = NonNullable<FormProps<Actions['rename']>['onResult']>
export type RenameCallbackResult = Expect<Equal<Parameters<RenameCallback>[0], RenameResult>>

export type RenameFormResult = Expect<Equal<Parameters<RenderRename>[0], RenameResult | null>>

// Declining the refresh doesn't change how the browser calls the action or what it receives.
export type NoteCall = Expect<
  Equal<Actions['note'], ActionCall<{ text: string }, { text: string; savedAt: number }, never>>
>

/** A Form renders its contents from the last answer. An invalid answer has the sent fields that the action preserves. */
export function ProjectForms({ actions }: { actions: Actions }) {
  return (
    <>
      <Form action={actions.rename} className="rename">
        {(result) => (
          <>
            <input name="name" defaultValue={result?.field('name').value ?? ''} />
            <input type="checkbox" name="pinned" value="true" aria-invalid={!!result?.field('pinned').error} />
            <button>Rename</button>
            {result?.status === 'success' && <output>{result.data.renamedBy}</output>}
          </>
        )}
      </Form>
      <Form action={actions.refresh}>
        <button>Refresh</button>
      </Form>
      <Form action={actions.note} className="note">
        {(result) => (
          <>
            <textarea name="text" defaultValue={result?.status === 'success' ? result.data.text : ''} />
            <button>Save note</button>
          </>
        )}
      </Form>
      {/* @ts-expect-error A form sends text, so it can't submit an action whose input must be a number. */}
      <Form action={actions.reorder} />
    </>
  )
}
