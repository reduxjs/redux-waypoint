import type {
  ComponentProps,
  ErrorBoundaryProps,
  LoaderArgs,
  PendingProps,
  RouteProps,
  SelectArgs,
} from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

import type { DiagnosticReason } from '../helpers/diagnostic'

import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query'
import { response } from '@reduxjs/waypoint'
import { expectTypeOf, test } from 'vitest'

type Layout = typeof import('../fixtures/module-types/layout')
type Project = typeof import('../fixtures/module-types/project')
type Activity = typeof import('../fixtures/module-types/activity')

type LoaderReason =
  'Return a plain record from every loader branch. Only route loaders can answer with Response or response().'
type SelectorReason = 'Return a plain record from every select branch.'
type AsyncSelectorReason = 'Return a record synchronously from select. Use read() inside select to wait for a promise.'

test('a layout with no loader receives children, decoded params, and empty data', () => {
  type Props = Parameters<Layout['default']>[0]

  expectTypeOf<Props['children']>().toEqualTypeOf<ReactNode>()
  expectTypeOf<Props['params']>().toEqualTypeOf<Readonly<Record<string, string | undefined>>>()

  expectTypeOf<Props>().toExtend<{ data: object; loaderData: object }>()
  expectTypeOf<{}>().toExtend<Props['data']>()
  expectTypeOf<{}>().toExtend<Props['loaderData']>()

  // @ts-expect-error This module has no loader declaring a project.
  expectTypeOf<Props['data']['project']>()
  // @ts-expect-error The raw loader view has no project either.
  expectTypeOf<Props['loaderData']['project']>()
})

test('a self-referencing module infers interface fields from a synchronous loader', () => {
  type Props = Parameters<Project['default']>[0]
  type ProjectData = { id: string }

  expectTypeOf<Project['loader']>().parameter(0).toEqualTypeOf<LoaderArgs<Project>>()
  expectTypeOf<LoaderArgs<Project>['request']>().toEqualTypeOf<Request>()
  expectTypeOf<LoaderArgs<Project>['params']>().toEqualTypeOf<Props['params']>()

  expectTypeOf<Props['data']>().toEqualTypeOf<{ project: ProjectData; showArchived: boolean }>()
  expectTypeOf<Props['loaderData']>().toEqualTypeOf<{ project: Promise<ProjectData>; showArchived: boolean }>()
})

test('an async loader returning an interface resolves only its top-level promise fields', () => {
  type Props = Parameters<Activity['default']>[0]
  type Deferred = { cursor: Promise<string | null> }

  expectTypeOf<Props['data']>().toEqualTypeOf<{ status: number; summary: string; deferred: Deferred }>()
  expectTypeOf<Props['loaderData']>().toEqualTypeOf<{ status: number; summary: Promise<string>; deferred: Deferred }>()
})

test('awaits custom thenables and keeps promises inside objects and arrays', () => {
  type Project = { title: string; activity: Promise<string[]> }
  type ProjectThenable = { then(resolve: (project: Project) => void): void }

  type Fields = {
    project: ProjectThenable
    related: readonly Promise<Project>[]
    __proto__: Promise<string>
  }

  type Props = RouteProps<{ loader: () => Promise<Fields> }>

  expectTypeOf<Props['loaderData']>().toEqualTypeOf<Fields>()
  expectTypeOf<Props['data']>().toEqualTypeOf<{
    project: Project
    related: readonly Promise<Project>[]
    __proto__: string
  }>()
})

test('preserves fields inferred directly from an object literal', () => {
  const loader = () => ({ title: Promise.resolve('Projects'), count: 1 })
  type Props = RouteProps<{ loader: typeof loader }>

  expectTypeOf<Props['loaderData']>().toEqualTypeOf<{ title: Promise<string>; count: number }>()
  expectTypeOf<Props['data']>().toEqualTypeOf<{ title: string; count: number }>()
})

test('preserves each branch of a union of valid records', () => {
  interface Available {
    kind: 'available'
    titles: Promise<string[]>
  }

  type Missing = { kind: 'missing'; reason: string }
  type Props = RouteProps<{ loader: () => Promise<Available | Missing> }>

  expectTypeOf<Props['loaderData']>().toEqualTypeOf<Available | Missing>()
  expectTypeOf<Props['data']>().toEqualTypeOf<{ kind: 'available'; titles: string[] } | Missing>()
})

test('invalid loader results provide no usable data or loaderData', () => {
  type LoaderIssue<Result> = DiagnosticReason<RouteProps<{ loader: () => Result }>['data' | 'loaderData']>

  expectTypeOf<LoaderIssue<number>>().toEqualTypeOf<LoaderReason>()
  expectTypeOf<LoaderIssue<Promise<string[]>>>().toEqualTypeOf<LoaderReason>()
  expectTypeOf<LoaderIssue<() => string>>().toEqualTypeOf<LoaderReason>()
  expectTypeOf<LoaderIssue<void>>().toEqualTypeOf<LoaderReason>()
  expectTypeOf<RouteProps<{ loader: () => never }>['data' | 'loaderData']>().toBeNever()

  expectTypeOf<
    DiagnosticReason<RouteProps<{ loader: string }>['data']>
  >().toEqualTypeOf<'Export loader as a function that returns a record or omit the export.'>()
})

test('a non-record branch invalidates the entire loader result', () => {
  type MixedIssue<Other> = DiagnosticReason<
    RouteProps<{ loader: () => Promise<{ name: string } | Other> }>['data' | 'loaderData']
  >

  expectTypeOf<MixedIssue<number>>().toEqualTypeOf<LoaderReason>()
  expectTypeOf<MixedIssue<null>>().toEqualTypeOf<LoaderReason>()
  expectTypeOf<MixedIssue<readonly string[]>>().toEqualTypeOf<LoaderReason>()
  expectTypeOf<MixedIssue<() => string>>().toEqualTypeOf<LoaderReason>()
})

test('a self-referencing module retains the supplied application store and loader inference', () => {
  type Module = typeof import('../fixtures/module-types/store-project')
  type AppStore = import('../fixtures/module-types/store-project').AppStore

  expectTypeOf<LoaderArgs<Module, AppStore>['store']>().toEqualTypeOf<AppStore>()
  expectTypeOf<Parameters<Module['default']>[0]['data']>().toEqualTypeOf<{ previous: number; current: number }>()
})

test('pending and error presentations expose only their available route context', () => {
  expectTypeOf<PendingProps>().toEqualTypeOf<Pick<LoaderArgs<{}>, 'params' | 'search'>>()
  expectTypeOf<ErrorBoundaryProps>().toEqualTypeOf<
    PendingProps & { error: { readonly message: string }; retry?: () => void }
  >()
})

test('a self-referencing selector reads raw loader fields and defines the projected data', () => {
  type Module = typeof import('../fixtures/module-types/project-selection')
  type Props = Parameters<Module['default']>[0]
  type Context = Parameters<Module['select']>[1]
  type Raw = ReturnType<Module['loader']>

  expectTypeOf<Context['loaderData']>().toEqualTypeOf<Raw>()
  expectTypeOf<Props['loaderData']>().toEqualTypeOf<Raw>()

  expectTypeOf<Context['params']>().toEqualTypeOf<LoaderArgs<Module>['params']>()
  expectTypeOf<Context['read']>().toEqualTypeOf<<T>(value: T) => Awaited<T>>()

  expectTypeOf<Props['data']>().toEqualTypeOf<{
    heading: string
    activity: string[]
    deferred: { activity: Promise<string[]> }
  }>()
})

test('a module with only a selector projects state with empty raw loader data', () => {
  type Module = typeof import('../fixtures/module-types/projects-count')
  type Props = Parameters<Module['default']>[0]

  expectTypeOf<Props['data']>().toEqualTypeOf<{ total: number; heading: string }>()
  expectTypeOf<Props['loaderData']>().toEqualTypeOf<SelectArgs<Module>['loaderData']>()
  expectTypeOf<{}>().toExtend<Props['loaderData']>()

  // @ts-expect-error Project count comes from the selector, not from a loader.
  expectTypeOf<Props['loaderData']['total']>()
})

test('invalid selector returns invalidate the projection and preserve the loader record', () => {
  type Raw = { id: string }
  type Props<Result> = RouteProps<{ loader: () => Raw; select: () => Result }>

  expectTypeOf<Props<never>['data']>().toBeNever()
  expectTypeOf<Props<Promise<Raw>>['loaderData']>().toEqualTypeOf<Raw>()

  expectTypeOf<DiagnosticReason<Props<Promise<Raw>>['data']>>().toEqualTypeOf<AsyncSelectorReason>()
  expectTypeOf<DiagnosticReason<Props<Raw | PromiseLike<Raw>>['data']>>().toEqualTypeOf<AsyncSelectorReason>()
  expectTypeOf<DiagnosticReason<Props<Raw | null>['data']>>().toEqualTypeOf<SelectorReason>()
  expectTypeOf<DiagnosticReason<Props<string>['data']>>().toEqualTypeOf<SelectorReason>()
  expectTypeOf<DiagnosticReason<Props<readonly string[]>['data']>>().toEqualTypeOf<SelectorReason>()
  expectTypeOf<DiagnosticReason<Props<() => Raw>['data']>>().toEqualTypeOf<SelectorReason>()
  expectTypeOf<DiagnosticReason<Props<Response>['data']>>().toEqualTypeOf<SelectorReason>()
})

test('each module in a union keeps its own loader record and presentation data', () => {
  type Selected = typeof import('../fixtures/module-types/project-selection')
  type PossibleModules = Project | Selected

  expectTypeOf<RouteProps<PossibleModules>>().toEqualTypeOf<RouteProps<Project> | RouteProps<Selected>>()
})

test('local schema outputs reach every authoring helper in the shipped declarations', () => {
  type Module = typeof import('../fixtures/module-types/filtered')
  type Inputs = { params: { id: number }; search: { tags: string[] } }
  expectTypeOf<LoaderArgs<Module>>().toExtend<Inputs>()
  expectTypeOf<SelectArgs<Module>>().toExtend<Inputs>()
  expectTypeOf<RouteProps<Module>>().toExtend<Inputs>()
  expectTypeOf<PendingProps<Module>>().toEqualTypeOf<Inputs>()
  expectTypeOf<ErrorBoundaryProps<Module>>().toExtend<Inputs>()
  expectTypeOf<RouteProps<Module>['loaderData']>().toEqualTypeOf<{ id: number; count: number }>()
  expectTypeOf<RouteProps<Module>['data']>().toEqualTypeOf<{ label: string }>()
  expectTypeOf<LoaderArgs<{}>['search']>().toEqualTypeOf<
    Readonly<Record<string, string | readonly string[] | undefined>>
  >()
})

test('a selector cannot hide an invalid loader and a non-function select points to its export', () => {
  type Module = { loader: () => { id: string } | undefined; select: () => { id: string } }

  expectTypeOf<DiagnosticReason<SelectArgs<Module>['loaderData']>>().toEqualTypeOf<LoaderReason>()
  expectTypeOf<DiagnosticReason<RouteProps<Module>['data']>>().toEqualTypeOf<LoaderReason>()
  expectTypeOf<
    DiagnosticReason<RouteProps<{ select: string }>['data']>
  >().toEqualTypeOf<'Export select as a synchronous function or omit the export.'>()
})

test('a malformed input schema names the export, while an omitted or undefined schema gives raw inputs', () => {
  type Module = { params: { id: string }; search: () => string }
  expectTypeOf<
    DiagnosticReason<LoaderArgs<Module>['params']>
  >().toEqualTypeOf<'Export params as a Standard Schema or omit it to use raw URL inputs.'>()
  expectTypeOf<
    DiagnosticReason<RouteProps<Module>['search']>
  >().toEqualTypeOf<'Export search as a Standard Schema or omit it to use raw URL inputs.'>()
  expectTypeOf<LoaderArgs<{ params: undefined; search: undefined }>['params' | 'search']>().toEqualTypeOf<
    LoaderArgs<{}>['params' | 'search']
  >()
})

test('loader fields accept query data and ordinary promises, but a dispatched initiate handle has server controls', () => {
  const api = createApi({
    baseQuery: fakeBaseQuery(),
    endpoints: (build) => ({
      count: build.query<number, void>({ queryFn: () => ({ data: 1 }) }),
      change: build.mutation<number, void>({ queryFn: () => ({ data: 2 }) }),
      pages: build.infiniteQuery<number, void, number>({
        infiniteQueryOptions: { initialPageParam: 0, getNextPageParam: () => undefined },
        queryFn: () => ({ data: 3 }),
      }),
    }),
  })
  type Handle<Thunk extends (...args: never[]) => (...args: never[]) => unknown> = ReturnType<ReturnType<Thunk>>
  type Query = Handle<typeof api.endpoints.count.initiate>
  type Mutation = Handle<typeof api.endpoints.change.initiate>
  type Infinite = Handle<typeof api.endpoints.pages.initiate>
  type Reason =
    'An RTK Query initiate() handle cannot be a loader field. Await request.unwrap() for data or return request.then(() => {}) to defer work.'

  type Route = { loader: () => Promise<{ count: Query | null } | { empty: true }>; select: () => { ignored: true } }
  expectTypeOf<DiagnosticReason<SelectArgs<Route>['loaderData']>>().toEqualTypeOf<Reason>()
  expectTypeOf<DiagnosticReason<RouteProps<Route>['data']>>().toEqualTypeOf<Reason>()

  function wrapped(request: Query | undefined) {
    return request ? response({ count: request }) : response({ missing: true }, { status: 404 })
  }
  expectTypeOf<DiagnosticReason<RouteProps<{ loader: typeof wrapped }>['data']>>().toEqualTypeOf<Reason>()

  type Component = { loader: () => { mutation?: Mutation } }
  expectTypeOf<DiagnosticReason<ComponentProps<Component, {}>['data']>>().toEqualTypeOf<Reason>()
  expectTypeOf<DiagnosticReason<RouteProps<{ loader: () => { pages: Infinite } }>['data']>>().toEqualTypeOf<Reason>()

  async function resolved(request: Query) {
    return { count: request.unwrap(), loaded: request.then(() => {}), settled: await request.unwrap() }
  }
  expectTypeOf<RouteProps<{ loader: typeof resolved }>['data']>().toEqualTypeOf<{
    count: number
    loaded: void
    settled: number
  }>()
})
