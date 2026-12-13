import type { ActionArgs, ActionCall, ActionResult, FormProps, RouteProps } from '@reduxjs/waypoint'

import type { AppStore } from '../fixtures/module-types/store-project'

import { action } from '@reduxjs/waypoint'
import { expectTypeOf, test } from 'vitest'
import { z } from 'zod'

type Renamable = typeof import('../fixtures/module-types/renamable')
type Guarded = typeof import('../fixtures/module-types/guarded')
type Actions = RouteProps<Renamable>['actions']

test('the handler receives the schema output and raw URL inputs', () => {
  action({
    input: z.object({ count: z.coerce.number() }),
    handler(input, { params, store }: ActionArgs<Renamable>) {
      expectTypeOf(input).toEqualTypeOf<{ count: number }>()
      expectTypeOf(params.id).toEqualTypeOf<string | undefined>()
      expectTypeOf(store.getState().waypoint.pathname).toEqualTypeOf<string>()
    },
  })
})

test('the browser sends the schema input and receives the handler’s result', () => {
  expectTypeOf<Parameters<Actions['rename']>[0]>().toEqualTypeOf<{ name: string; pinned?: unknown }>()
  expectTypeOf<ReturnType<Actions['rename']>>().toEqualTypeOf<
    Promise<ActionResult<{ id: number; name: string; pinned: boolean }>>
  >()
  expectTypeOf<Actions['download']>().toEqualTypeOf<ActionCall<undefined, never, never>>()
  expectTypeOf<Actions['save']>().toEqualTypeOf<ActionCall<boolean, { saved: boolean }, never>>()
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
    input: z.boolean(),
    // @ts-expect-error A native Response branch doesn't make a Date valid JSON data.
    handler: (download) => (download ? new Response() : new Date()),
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

test('an action preserves only fields its input names', () => {
  action({ input: z.object({ name: z.string(), password: z.string() }), preserve: ['name'], handler() {} })

  // @ts-expect-error The input has no field named "nmae".
  action({ input: z.object({ name: z.string() }), preserve: ['nmae'], handler() {} })

  // Each object in a union names its own fields.
  action({
    input: z.union([z.object({ kind: z.literal('email'), email: z.string() }), z.object({ kind: z.literal('phone') })]),
    preserve: ['email', 'kind'],
    handler() {},
  })

  // A form names a numeric key with a string.
  action({ input: z.object({ 0: z.string(), note: z.string() }), preserve: ['0', 'note'], handler() {} })

  // A record or an unknown input can receive any field.
  action({ input: z.record(z.string(), z.string()), preserve: ['anything'], handler() {} })
  action({ input: z.unknown(), preserve: ['anything'], handler() {} })

  // @ts-expect-error An input that isn't an object has no fields.
  action({ input: z.string(), preserve: ['name'], handler() {} })
})

test('preserving fields doesn’t change how the browser calls the action', () => {
  const declared = action({
    input: z.object({ name: z.string() }),
    preserve: ['name'],
    handler: ({ name }) => ({ name }),
  })

  expectTypeOf(declared.handler).parameter(0).toEqualTypeOf<{ name: string }>()
  expectTypeOf(declared.preserve).toEqualTypeOf<readonly 'name'[] | undefined>()
})

test('declining the refresh after a success doesn’t change how the browser calls the action', () => {
  expectTypeOf<Actions['note']>().toEqualTypeOf<ActionCall<{ text: string }, { text: string }, never>>()

  // @ts-expect-error The option is a boolean, not a policy name.
  action({ input: z.object({ note: z.string() }), revalidate: 'none', handler() {} })
})

test('an unannotated handler receives raw URL inputs and request services', () => {
  action({
    input: z.undefined(),
    handler(_, { params, search, request, store, context }) {
      expectTypeOf(request).toEqualTypeOf<Request>()
      expectTypeOf(context).toEqualTypeOf<ActionArgs['context']>()
      expectTypeOf(store).toEqualTypeOf<ActionArgs['store']>()
      expectTypeOf(params.id).toEqualTypeOf<string | undefined>()
      expectTypeOf(search.tags).toEqualTypeOf<string | readonly string[] | undefined>()
    },
  })
})

test('reusable handlers must accept raw URL inputs', () => {
  const actions = {
    reusable: action({
      input: z.string(),
      handler(text, _args: { params: Readonly<Record<string, string | undefined>> }) {
        return text
      },
    }),
    numericId: action({
      input: z.string(),
      handler(text, _args: { params: { id: number } }) {
        return text
      },
    }),
    singleTag: action({
      input: z.string(),
      handler(text, _args: { search: Record<string, string | undefined> }) {
        return text
      },
    }),
  }
  type Calls = RouteProps<{ actions: typeof actions }>['actions']
  expectTypeOf<Calls['reusable']>().toEqualTypeOf<ActionCall<string, string, never>>()

  function call(bound: Calls) {
    // @ts-expect-error URL parameters are strings and may be missing.
    void bound.numericId('test')
    // @ts-expect-error A query field can have multiple values.
    void bound.singleTag('test')
  }
  expectTypeOf(call).toBeFunction()
})

test('an action can name just the optional URL fields it reads', () => {
  type Filters = {
    params: { id?: string }
    search: { tag?: string | readonly string[]; sort?: string | readonly string[] | undefined }
  }
  const filter = action({
    input: z.string(),
    handler(text, { params, search }: Filters) {
      return { id: params.id ?? text, tags: search.tag ?? [] }
    },
  })
  const actions = {
    filter,
    visits: action({
      handler(_, { store }: ActionArgs<Renamable, AppStore>) {
        return store.dispatch('readVisits')
      },
    }),
    inferred: action({
      handler(_, { params }) {
        return params.id ?? 'none'
      },
    }),
  }

  type Calls = RouteProps<{ actions: typeof actions }>['actions']
  type Result = { id: string; tags: string | readonly string[] }
  expectTypeOf<Calls['filter']>().toEqualTypeOf<ActionCall<string, Result, never>>()
  expectTypeOf<ReturnType<Calls['visits']>>().toEqualTypeOf<Promise<ActionResult<number>>>()
  expectTypeOf<ReturnType<Calls['inferred']>>().toEqualTypeOf<Promise<ActionResult<string>>>()
})

test('optional URL fields must accept every value they can receive when present', () => {
  const actions = {
    singleTag: action({
      handler(_, { search }: { search: { tag?: string } }) {
        return search.tag?.trim()
      },
    }),
    numericId: action({
      handler(_, { params }: { params: { id?: number } }) {
        return params.id?.toFixed()
      },
    }),
    mutableTags: action({
      handler(_, { search }: { search: { tag?: string | string[] } }) {
        if (Array.isArray(search.tag)) search.tag.sort()
      },
    }),
    mixed: action({
      handler(_, { search }: { search: { tag?: string; [name: string]: unknown } }) {
        return search.tag?.trim()
      },
    }),
    alternatives: action({
      handler(_, args: { params: { id?: number } } | { search: { tag?: string } }) {
        return 'params' in args ? args.params.id?.toFixed() : args.search.tag?.trim()
      },
    }),
  }

  function call(bound: RouteProps<{ actions: typeof actions }>['actions']) {
    // @ts-expect-error A repeated query field supplies a readonly array.
    void bound.singleTag()
    // @ts-expect-error An optional path parameter still receives a string when present.
    void bound.numericId()
    // @ts-expect-error The handler cannot require mutable query arrays.
    void bound.mutableTags()
    // @ts-expect-error A broad index signature cannot hide a narrower named field.
    void bound.mixed()
    // @ts-expect-error Neither branch accepts the raw URL inputs.
    void bound.alternatives()
  }
  expectTypeOf(call).toBeFunction()
})

test('an argumentless action receives undefined and retains route and result inference', () => {
  type Module = { actions: { visit: typeof visit } }
  const visit = action({
    handler(input, { params }: ActionArgs<Module>) {
      expectTypeOf(input).toEqualTypeOf<undefined>()
      return { id: params.id ?? 'missing' }
    },
  })
  type Visit = RouteProps<Module>['actions']['visit']

  function check(call: Visit) {
    expectTypeOf(call()).toEqualTypeOf<Promise<ActionResult<{ id: string }>>>()
    void call(undefined, { signal: new AbortController().signal })
    // @ts-expect-error An argumentless action accepts no fields.
    void call({ id: '42' })
    // @ts-expect-error null is an explicit payload.
    void call(null)
  }
  expectTypeOf(check).toBeFunction()
  // @ts-expect-error An argumentless action has no field names to preserve.
  action({ preserve: ['name'], handler() {} })
  // @ts-expect-error Omitting a schema does not make a Date valid action data.
  action({ handler: () => new Date() })
})

test('only the literal preserved names reach the form, even when the schema transforms the submitted fields', () => {
  const input = z.object({
    count: z.coerce.number(),
    labels: z.union([z.string(), z.array(z.string())]).optional(),
    secret: z.string(),
  })
  const save = action({ input, preserve: ['count', 'labels'], handler() {} })
  const actions = { save }
  type Call = RouteProps<{ actions: typeof actions }>['actions']['save']
  type Render = Extract<FormProps<Call>['children'], (result: never) => unknown>
  type Values = Extract<Parameters<Render>[0], { status: 'invalid' }>['values']
  expectTypeOf<keyof Values>().toEqualTypeOf<'count' | 'labels'>()
  expectTypeOf<Values['count']>().toEqualTypeOf<string | readonly string[] | undefined>()
})
