import type { FormProps, FormResult, RouteProps } from '@reduxjs/waypoint'

import type { Equal, Expect } from '../assert'
import type * as ProjectModule from '../server/project'

import { Form } from '@reduxjs/waypoint'

type Actions = RouteProps<typeof ProjectModule>['actions']
type Renamed = Extract<Awaited<ReturnType<Actions['rename']>>, { status: 'success' }>['data']
type RenderRename = Extract<FormProps<Actions['rename']>['children'], (result: never) => unknown>

export type RenameFormResult = Expect<Equal<Parameters<RenderRename>[0], FormResult<Renamed> | null>>

/** A Form renders its contents from the last answer. An invalid answer has the sent fields that the action preserves. */
export function ProjectForms({ actions }: { actions: Actions }) {
  return (
    <>
      <Form action={actions.rename} className="rename">
        {(result) => (
          <>
            <input name="name" defaultValue={result?.status === 'invalid' ? String(result.values.name ?? '') : ''} />
            <input type="checkbox" name="pinned" value="true" />
            <button>Rename</button>
            {result?.status === 'success' && <output>{result.data.renamedBy}</output>}
          </>
        )}
      </Form>
      {/* @ts-expect-error A form sends text, so it can't submit an action whose input must be a number. */}
      <Form action={actions.reorder} />
    </>
  )
}
