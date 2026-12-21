import type { RouteData, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { Update } from '../fixtures/module-types/project-records.server'

import { useRouteData } from '@reduxjs/waypoint'
import { assertType, expectTypeOf, test } from 'vitest'

type Project = typeof import('../fixtures/module-types/parent-project')
type Members = typeof import('../fixtures/module-types/project-members')
type Activity = typeof import('../fixtures/module-types/activity')
type Layout = typeof import('../fixtures/module-types/layout')

test('a route’s data has its raw URL inputs, its selected data, and its original loader record', () => {
  expectTypeOf<RouteData<Project>>().toEqualTypeOf<
    Pick<RouteProps<Project>, 'params' | 'search' | 'data' | 'loaderData'>
  >()

  expectTypeOf<RouteData<Project>['params']>().toEqualTypeOf<Readonly<Record<string, string | undefined>>>()
  expectTypeOf<RouteData<Project>['search']>().toEqualTypeOf<
    Readonly<Record<string, string | readonly string[] | undefined>>
  >()
  expectTypeOf<RouteData<Project>['data']>().toEqualTypeOf<{ name: string; title: string }>()
  expectTypeOf<RouteData<Project>['loaderData']>().toEqualTypeOf<{ name: string; update: Promise<Update> }>()

  expectTypeOf<RouteData<Project>>().not.toHaveProperty('children')
  expectTypeOf<RouteData<Project>>().not.toHaveProperty('actions')
})

test('useRouteData infers the data of the route module its type argument names', () => {
  const project = useRouteData<Project>('/projects/:id')

  expectTypeOf(project).toEqualTypeOf<RouteData<Project>>()
  expectTypeOf(project.params.id).toEqualTypeOf<string | undefined>()
  expectTypeOf(project.search.compare).toEqualTypeOf<string | readonly string[] | undefined>()
  expectTypeOf(project.data.title).toEqualTypeOf<string>()
})

test('a deferred loader field stays the Promise the route received', () => {
  const project = useRouteData<Project>('/projects/:id')
  expectTypeOf(project.loaderData.update).toEqualTypeOf<Promise<Update>>()

  // An async loader's record resolves for the route's data, and its promise fields stay deferred.
  const activity = useRouteData<Activity>('/activity')
  expectTypeOf(activity.loaderData.summary).toEqualTypeOf<Promise<string>>()
  expectTypeOf(activity.data.summary).toEqualTypeOf<string>()
})

test('a route without a loader has raw params and empty records', () => {
  const layout = useRouteData<Layout>('/')

  expectTypeOf(layout.params).toEqualTypeOf<Readonly<Record<string, string | undefined>>>()
  expectTypeOf<{}>().toExtend<typeof layout.data>()
  expectTypeOf<{}>().toExtend<typeof layout.loaderData>()
})

test('a pattern type-checks only once the route module’s type is named', () => {
  type Unnamed = Parameters<typeof useRouteData<never>>[0]

  expectTypeOf<string>().not.toExtend<Unnamed>()

  // @ts-expect-error A name needs a corresponding NamedRouteModules registration.
  assertType(useRouteData('project'))
  expectTypeOf<Parameters<typeof useRouteData<Project>>[0]>().toEqualTypeOf<`/${string}`>()

  // @ts-expect-error Without the module type, the pattern doesn’t type-check.
  assertType(useRouteData('/projects/:id'))

  // @ts-expect-error A route’s pattern starts with a slash.
  assertType(useRouteData<Project>('projects/:id'))
})

test('a route selector reads the inputs and loader record of a route above it, but not its selected data', () => {
  function select(_state: unknown, { routeData }: SelectArgs<Members>) {
    const project = routeData<Project>('/projects/:id')

    expectTypeOf(project).toEqualTypeOf<Omit<RouteData<Project>, 'data'>>()
    expectTypeOf(project.params.id).toEqualTypeOf<string | undefined>()
    expectTypeOf(project.loaderData.update).toEqualTypeOf<Promise<Update>>()
    expectTypeOf(project).not.toHaveProperty('data')

    // @ts-expect-error Without the module type, the pattern doesn’t type-check.
    return routeData('/projects/:id')
  }

  expectTypeOf(select).toBeFunction()
})

test('what a selector reads from a route above it shapes the route’s own data', () => {
  expectTypeOf<RouteProps<Members>['data']>().toEqualTypeOf<{ projectId: number; compare: string }>()
})

test('a managed component’s selector can’t read the routes above it', () => {
  type Inputs = { projectId: string }

  expectTypeOf<SelectArgs<Project>>().toHaveProperty('routeData')
  expectTypeOf<SelectArgs<Project, Inputs>>().not.toHaveProperty('routeData')
  expectTypeOf<SelectArgs<{ loader: () => { count: number } }, Inputs>>().not.toHaveProperty('routeData')
  expectTypeOf<SelectArgs<Project, {}>>().not.toHaveProperty('routeData')
})

test('a type-only reference infers the data of a route whose loader reads server-only code', () => {
  type Records = typeof import('../fixtures/module-types/project-records.server')

  expectTypeOf<RouteData<Project>['loaderData']>().toEqualTypeOf<ReturnType<Records['readProject']>>()
})
