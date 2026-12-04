import type { ErrorProps, LoaderArgs, PendingProps, RouteProps, SelectArgs } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

import { expectTypeOf, test } from 'vitest'

type Layout = typeof import('../fixtures/module-types/layout')
type Project = typeof import('../fixtures/module-types/project')
type Activity = typeof import('../fixtures/module-types/activity')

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
  type LoaderViews<Result> = RouteProps<{ loader: () => Result }>['data' | 'loaderData']

  expectTypeOf<LoaderViews<number>>().toBeNever()
  expectTypeOf<LoaderViews<Promise<string[]>>>().toBeNever()
  expectTypeOf<LoaderViews<() => string>>().toBeNever()
  expectTypeOf<LoaderViews<void>>().toBeNever()
  expectTypeOf<LoaderViews<Promise<Response>>>().toBeNever()

  expectTypeOf<RouteProps<{ loader: string }>>().toBeNever()
})

test('a non-record branch invalidates the entire loader result', () => {
  type MixedViews<Other> = RouteProps<{ loader: () => Promise<{ name: string } | Other> }>['data' | 'loaderData']

  expectTypeOf<MixedViews<number>>().toBeNever()
  expectTypeOf<MixedViews<null>>().toBeNever()
  expectTypeOf<MixedViews<readonly string[]>>().toBeNever()
  expectTypeOf<MixedViews<() => string>>().toBeNever()
  expectTypeOf<MixedViews<Response>>().toBeNever()
})

test('a self-referencing module retains the supplied application store and loader inference', () => {
  type Module = typeof import('../fixtures/module-types/store-project')
  type AppStore = import('../fixtures/module-types/store-project').AppStore

  expectTypeOf<LoaderArgs<Module, AppStore>['store']>().toEqualTypeOf<AppStore>()
  expectTypeOf<Parameters<Module['default']>[0]['data']>().toEqualTypeOf<{ previous: number; current: number }>()
})

test('pending and error presentations expose only their available route context', () => {
  expectTypeOf<PendingProps>().toEqualTypeOf<Pick<LoaderArgs<{}>, 'params' | 'search'>>()
  expectTypeOf<ErrorProps>().toEqualTypeOf<PendingProps & { error: { readonly message: string }; retry?: () => void }>()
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

  expectTypeOf<Props<Promise<Raw>>['loaderData']>().toEqualTypeOf<Raw>()

  expectTypeOf<Props<Promise<Raw>>['data']>().toBeNever()
  expectTypeOf<Props<Raw | PromiseLike<Raw>>['data']>().toBeNever()
  expectTypeOf<Props<Raw | null>['data']>().toBeNever()
  expectTypeOf<Props<string>['data']>().toBeNever()
  expectTypeOf<Props<readonly string[]>['data']>().toBeNever()
  expectTypeOf<Props<() => Raw>['data']>().toBeNever()
  expectTypeOf<Props<Response>['data']>().toBeNever()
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
  expectTypeOf<ErrorProps<Module>>().toExtend<Inputs>()
  expectTypeOf<RouteProps<Module>['loaderData']>().toEqualTypeOf<{ id: number; count: number }>()
  expectTypeOf<RouteProps<Module>['data']>().toEqualTypeOf<{ label: string }>()
  expectTypeOf<LoaderArgs<{}>['search']>().toEqualTypeOf<
    Readonly<Record<string, string | readonly string[] | undefined>>
  >()
})
