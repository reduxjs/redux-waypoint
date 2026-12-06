import type { ActionArgs, ActionResult, RouteProps } from '@reduxjs/waypoint'

import { action } from '@reduxjs/waypoint'
import { expectTypeOf, test } from 'vitest'
import { z } from 'zod'

type Renamable = typeof import('../fixtures/module-types/renamable')
type Guarded = typeof import('../fixtures/module-types/guarded')
type Actions = RouteProps<Renamable>['actions']

test('the handler receives the schema output and the route’s parsed inputs', () => {
  action({
    input: z.object({ count: z.coerce.number() }),
    handler(input, { params, store }: ActionArgs<Renamable>) {
      expectTypeOf(input).toEqualTypeOf<{ count: number }>()
      expectTypeOf(params).toEqualTypeOf<{ id: number }>()
      expectTypeOf(store.getState().waypoint.pathname).toEqualTypeOf<string>()
    },
  })
})

test('the browser sends the schema input and receives the handler’s result', () => {
  expectTypeOf<Parameters<Actions['rename']>[0]>().toEqualTypeOf<{ name: string; pinned?: unknown }>()
  expectTypeOf<ReturnType<Actions['rename']>>().toEqualTypeOf<
    Promise<ActionResult<{ id: number; name: string; pinned: boolean }>>
  >()
  expectTypeOf<ReturnType<Actions['archive']>>().toEqualTypeOf<Promise<ActionResult<void>>>()
})

test('a result is narrowed by its status', () => {
  async function rename(actions: Actions) {
    const result = await actions.rename({ name: 'Renamed' }, { signal: new AbortController().signal })

    if (result.status === 'success') return result.data.name
    if (result.status === 'invalid') return result.issues.map((issue) => issue.message).join()
    if (result.status === 'redirect') return result.location

    return result.code
  }

  expectTypeOf(rename).returns.toEqualTypeOf<Promise<string | number>>()
})

test('a module without actions receives no actions prop', () => {
  expectTypeOf<RouteProps<Guarded>>().not.toHaveProperty('actions')
})

test('a handler’s result must travel as JSON', () => {
  action({
    input: z.undefined(),
    // @ts-expect-error A Date doesn't survive the JSON round trip.
    handler: () => ({ renamedAt: new Date() }),
  })

  action({
    input: z.undefined(),
    // @ts-expect-error A Map has no JSON form.
    async handler() {
      return new Map<string, number>()
    },
  })
})

test('the input must arrive as JSON, though coerced fields accept anything', () => {
  // @ts-expect-error A Date arrives as a string, so this schema would reject every call.
  action({ input: z.object({ due: z.date() }), handler() {} })

  // @ts-expect-error JSON has no bigint.
  action({ input: z.bigint(), handler() {} })

  action({ input: z.object({ due: z.coerce.date(), tags: z.array(z.string()).optional() }), handler() {} })
  action({ input: z.unknown(), handler() {} })
})

test('the input must be a Standard Schema', () => {
  // @ts-expect-error An action validates its input.
  action({ input: (value: unknown) => value, handler() {} })
})

test('the input is required unless the schema accepts undefined', () => {
  async function call(actions: Actions) {
    // @ts-expect-error Rename needs a name.
    await actions.rename({})
    await actions.archive()
    await actions.archive(undefined, { signal: new AbortController().signal })
  }

  expectTypeOf(call).toBeFunction()
})
