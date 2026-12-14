import type { FormProps, RouteActionCall, RouteProps } from '@reduxjs/waypoint'

import type * as ProjectModule from '../server/project'

import { Form } from '@reduxjs/waypoint'

export function InlineForm<Call extends RouteActionCall>(props: FormProps<Call>) {
  return <Form {...props} className="inline" />
}

export function ProjectForms({ actions }: Pick<RouteProps<typeof ProjectModule>, 'actions'>) {
  return (
    <>
      <InlineForm
        action={actions.rename}
        onResult={(result) => {
          if (result.status === 'success') result.data.renamedBy.toUpperCase()
          if (result.status === 'invalid') {
            // @ts-expect-error The handler accepts pinned, but the action only preserves name.
            void result.values.pinned
          }
        }}
      >
        {(result) => <input name="name" defaultValue={result?.status === 'invalid' ? result.values.name : ''} />}
      </InlineForm>
      <InlineForm action={actions.refresh}>
        {(result) => {
          if (result?.status === 'invalid') {
            // @ts-expect-error An argumentless action preserves no fields.
            return result.values.name
          }
          return <button>Refresh</button>
        }}
      </InlineForm>
      {/* @ts-expect-error A wrapped Form still cannot submit a field that must already be a number. */}
      <InlineForm action={actions.reorder} />
    </>
  )
}
