import type { ActionIssue, ActionResult, RouteProps } from '@reduxjs/waypoint'

import { action, useAction } from '@reduxjs/waypoint'
import { expectTypeOf, test } from 'vitest'

type Actions = RouteProps<typeof import('../fixtures/module-types/renamable')>['actions']

test('submit accepts the same input and options as the action and returns a typed answer', () => {
  function Rename({ rename }: Pick<Actions, 'rename'>) {
    const { pending, submit, result, reset } = useAction(rename)

    type Renamed = { id: number; name: string; pinned: boolean }
    type Answer = ActionResult<Renamed> | { readonly status: 'unanswered' }

    expectTypeOf(submit).parameters.toEqualTypeOf<Parameters<Actions['rename']>>()
    expectTypeOf(pending).toBeBoolean()
    expectTypeOf(reset).toEqualTypeOf<() => void>()
    expectTypeOf(result).toEqualTypeOf<Answer | null>()
    if (result?.status === 'success') expectTypeOf(result.data).toEqualTypeOf<Renamed>()
    if (result?.status === 'invalid') {
      expectTypeOf(result.issues).toEqualTypeOf<readonly ActionIssue[]>()
      expectTypeOf(result).not.toHaveProperty('values')
    }

    const answer = submit({ name: 'Apollo' }, { signal: new AbortController().signal })
    expectTypeOf(answer).toEqualTypeOf<Promise<Answer | undefined>>()
    // @ts-expect-error A name is required.
    void submit()
    // @ts-expect-error The action expects a string.
    void submit({ name: 42 })
    // @ts-expect-error Revalidation is set on the declaration.
    void submit({ name: 'Apollo' }, { revalidate: false })
  }

  expectTypeOf(Rename).toBeFunction()
})

test('optional and absent input can be omitted or skipped to pass options', () => {
  const actions = { greet: action({ handler: (name?: string) => name ?? 'Guest' }) }
  type Greet = RouteProps<{ actions: typeof actions }>['actions']['greet']

  function Controls({ greet, archive }: { greet: Greet; archive: Actions['archive'] }) {
    const greeting = useAction(greet)
    const archiving = useAction(archive)
    const options = { signal: new AbortController().signal }

    void greeting.submit()
    void greeting.submit('Ada')
    void greeting.submit(undefined, options)
    // @ts-expect-error Optional input still has a type.
    void greeting.submit(1)

    void archiving.submit()
    void archiving.submit(undefined, options)
    // @ts-expect-error This action has no input fields.
    void archiving.submit({ name: 'Apollo' })

    if (greeting.result?.status === 'success') expectTypeOf(greeting.result.data).toBeString()
    if (archiving.result?.status === 'success') expectTypeOf(archiving.result.data).toBeVoid()
  }

  expectTypeOf(Controls).toBeFunction()
})
