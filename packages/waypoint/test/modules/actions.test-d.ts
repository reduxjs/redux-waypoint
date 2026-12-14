import type { ActionArgs, ActionCall, ActionResult, FormProps, RouteProps } from '@reduxjs/waypoint'

import type { AppStore } from '../fixtures/module-types/store-project'

import { action, response } from '@reduxjs/waypoint'
import { expectTypeOf, test } from 'vitest'

type Renamable = typeof import('../fixtures/module-types/renamable')
type Guarded = typeof import('../fixtures/module-types/guarded')
type Actions = RouteProps<Renamable>['actions']

test('the handler declares its input and receives raw URL values', () => {
  action({
    handler(input: { count: number }, { params, store }: ActionArgs<Renamable>) {
      expectTypeOf(input).toEqualTypeOf<{ count: number }>()
      expectTypeOf(params.id).toEqualTypeOf<string | undefined>()
      expectTypeOf(store.getState().waypoint.pathname).toEqualTypeOf<string>()
    },
  })
})

test('the browser sends the annotated input and receives only successful data', () => {
  expectTypeOf<Parameters<Actions['rename']>[0]>().toEqualTypeOf<{ name: string; pinned?: boolean }>()
  expectTypeOf<ReturnType<Actions['rename']>>().toEqualTypeOf<
    Promise<ActionResult<{ id: number; name: string; pinned: boolean }>>
  >()
  expectTypeOf<Actions['download']>().toEqualTypeOf<ActionCall<undefined | Record<string, never>, never, never>>()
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
    // @ts-expect-error A Date doesn't survive the JSON round trip.
    handler: () => ({ renamedAt: new Date() }),
  })

  action({
    // @ts-expect-error A native Response branch doesn't make a Date valid JSON data.
    handler: (download: boolean) => (download ? new Response() : new Date()),
  })

  action({
    // @ts-expect-error A Map has no JSON form.
    async handler() {
      return new Map<string, number>()
    },
  })
})

test('the handler must accept JSON input', () => {
  // @ts-expect-error A date arrives as a string.
  action({ handler(_input: { due: Date }) {} })
  // @ts-expect-error A broader union member cannot hide the other branch's Date.
  action({ handler(_input: { name: string } | { name: string; due: Date }) {} })
  // @ts-expect-error JSON has no bigint.
  action({ handler(_input: bigint) {} })
  action({ handler(_input: { due: unknown; tags?: string[] }) {} })
  action({ handler(_input: unknown) {} })
})

test('the removed input option is rejected on literals, variables and spreads', () => {
  const options = { input: {} }
  const declaration = {
    ...options,
    handler(input: { name: string }) {
      return input.name
    },
  }

  // @ts-expect-error Declare input on the handler.
  action({ input: {}, handler() {} })
  // @ts-expect-error An inferred variable cannot carry the obsolete option either.
  action(declaration)
  // @ts-expect-error Spreading the option still supplies it.
  action({ ...options, handler() {} })

  const valid = { handler: declaration.handler }
  expectTypeOf(action(valid).handler).parameter(0).toEqualTypeOf<{ name: string }>()
})

test('only an issues record with status 422 is an action validation result', () => {
  const issues = [{ path: ['name'], message: 'Enter a name.' }]
  const actions = {
    numeric: action({
      handler(input: string) {
        if (!input) return response({ issues }, { status: 422 })
        return { saved: true }
      },
    }),
    invalid: action({ handler: () => response({ issues }, { status: 'unprocessable_content' }) }),
    ordinary: action({ handler: () => ({ issues }) }),
  }
  type Calls = RouteProps<{ actions: typeof actions }>['actions']
  expectTypeOf<Calls['numeric']>().toEqualTypeOf<ActionCall<string, { saved: boolean }, never>>()
  expectTypeOf<ReturnType<Calls['invalid']>>().toEqualTypeOf<Promise<ActionResult<never>>>()
  expectTypeOf<ReturnType<Calls['ordinary']>>().toEqualTypeOf<Promise<ActionResult<{ issues: typeof issues }>>>()

  // @ts-expect-error The status must be 422.
  action({ handler: () => response({ issues }, { status: 'bad_request' }) })
  // @ts-expect-error A status alone cannot describe an invalid submission.
  action({ handler: () => response({ saved: true }, { status: 422 }) })
  // @ts-expect-error An issue must have a string message.
  action({ handler: () => response({ issues: [{ message: 42 }] }, { status: 422 }) })
  // @ts-expect-error Only the issues field belongs in a validation answer.
  action({ handler: () => response({ issues, privateValue: true }, { status: 422 }) })
  // @ts-expect-error Validation answers do not carry arbitrary response options.
  action({ handler: () => response({ issues }, { status: 422, headers: { 'X-Extra': 'lost' } }) })
  // @ts-expect-error There is no custom status text in the invalid result protocol.
  action({ handler: () => response({ issues }, { status: 'unprocessable_content', statusText: 'Custom' }) })
})

test('the input is required unless the handler accepts undefined', () => {
  const optional = action({
    handler(input?: { name: string }) {
      return input?.name ?? 'Guest'
    },
  })
  type Optional = RouteProps<{ actions: { optional: typeof optional } }>['actions']['optional']

  async function call(actions: Actions, greet: Optional) {
    await greet()
    await greet({ name: 'Ada' })
    // @ts-expect-error Optional input still has a known shape.
    await greet({ name: 42 })
    // @ts-expect-error Rename needs a name.
    await actions.rename({})
    await actions.archive()
    await actions.archive(undefined, { signal: new AbortController().signal })
  }

  expectTypeOf(call).toBeFunction()
})

test('an action preserves only fields its input names', () => {
  action({ preserve: ['name'], handler(_input: { name: string; password: string }) {} })

  // @ts-expect-error The input has no field named "nmae".
  action({ preserve: ['nmae'], handler(_input: { name: string }) {} })

  type Choice = { kind: 'email'; email: string } | { kind: 'phone' }
  action({ preserve: ['email', 'kind'], handler(_input: Choice) {} })
  action({ preserve: ['0', 'note'], handler(_input: { 0: string; note: string }) {} })
  action({ preserve: ['anything'], handler(_input: Record<string, string>) {} })
  action({ preserve: ['anything'], handler(_input: unknown) {} })

  // @ts-expect-error An input that isn't an object has no fields.
  action({ preserve: ['name'], handler(_input: string) {} })
})

test('preserving fields doesn’t change how the browser calls the action', () => {
  const declared = action({
    preserve: ['name'],
    handler(input: { name: string }, { params }) {
      expectTypeOf(params.id).toEqualTypeOf<string | undefined>()
      return { name: input.name }
    },
  })

  expectTypeOf(declared.handler).parameter(0).toEqualTypeOf<{ name: string }>()
  expectTypeOf(declared.preserve).toEqualTypeOf<readonly 'name'[] | undefined>()
  type Call = RouteProps<{ actions: { rename: typeof declared } }>['actions']['rename']
  expectTypeOf<Call>().toEqualTypeOf<ActionCall<{ name: string }, { name: string }, 'name'>>()
})

test('declining the refresh after a success doesn’t change how the browser calls the action', () => {
  expectTypeOf<Actions['note']>().toEqualTypeOf<ActionCall<{ text: string }, { text: string }, never>>()

  // @ts-expect-error The option is a boolean, not a policy name.
  action({ revalidate: 'none', handler() {} })
})

test('an unannotated handler receives raw URL inputs and request services', () => {
  action({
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
      handler(text: string, _args: { params: Readonly<Record<string, string | undefined>> }) {
        return text
      },
    }),
    numericId: action({
      handler(text: string, _args: { params: { id: number } }) {
        return text
      },
    }),
    singleTag: action({
      handler(text: string, _args: { search: Record<string, string | undefined> }) {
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
    handler(text: string, { params, search }: Filters) {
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
  // @ts-expect-error Argumentless actions still return JSON data.
  action({ handler: () => new Date() })
})

test('only the literal preserved names reach the form, with their original submitted values', () => {
  type Fields = { count: string; labels?: string | readonly string[]; secret: string }
  const save = action({ preserve: ['count', 'labels'], handler(_input: Fields) {} })
  const actions = { save }
  type Call = RouteProps<{ actions: typeof actions }>['actions']['save']
  type Render = Extract<FormProps<Call>['children'], (result: never) => unknown>
  type Values = Extract<Parameters<Render>[0], { status: 'invalid' }>['values']
  expectTypeOf<keyof Values>().toEqualTypeOf<'count' | 'labels'>()
  expectTypeOf<Values['count']>().toEqualTypeOf<string | readonly string[] | undefined>()
})
