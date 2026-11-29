import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

import { expectTypeOf, test } from 'vitest'

type Layout = typeof import('./fixtures/module-types/layout')
type Project = typeof import('./fixtures/module-types/project')
type Activity = typeof import('./fixtures/module-types/activity')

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

test('a self-referencing module infers a synchronous loader result without a return annotation', () => {
  type Props = Parameters<Project['default']>[0]
  type ProjectData = { id: string }

  expectTypeOf<Project['loader']>().parameter(0).toEqualTypeOf<LoaderArgs<Project>>()
  expectTypeOf<LoaderArgs<Project>['request']>().toEqualTypeOf<Request>()
  expectTypeOf<LoaderArgs<Project>['params']>().toEqualTypeOf<Props['params']>()
  expectTypeOf<Props['data']>().toEqualTypeOf<{ project: ProjectData; showArchived: boolean }>()
  expectTypeOf<Props['loaderData']>().toEqualTypeOf<{ project: Promise<ProjectData>; showArchived: boolean }>()
})

test('only top-level promise fields are fulfilled in data, and loaderData retains their promises', () => {
  type Props = Parameters<Activity['default']>[0]
  type Deferred = { cursor: Promise<string | null> }

  expectTypeOf<Props['data']>().toEqualTypeOf<{ status: number; summary: string; deferred: Deferred }>()
  expectTypeOf<Props['loaderData']>().toEqualTypeOf<{ status: number; summary: Promise<string>; deferred: Deferred }>()
})

test('invalid loader results provide no usable data or loaderData', () => {
  type LoaderViews<Result> = RouteProps<{ loader: () => Result }>['data' | 'loaderData']

  expectTypeOf<LoaderViews<number>>().toBeNever()
  expectTypeOf<LoaderViews<Promise<string[]>>>().toBeNever()
  expectTypeOf<LoaderViews<() => string>>().toBeNever()
  expectTypeOf<LoaderViews<void>>().toBeNever()
  expectTypeOf<LoaderViews<Promise<Response>>>().toBeNever()
  expectTypeOf<LoaderViews<{ name: string } | null>>().toBeNever()
  expectTypeOf<RouteProps<{ loader: string }>>().toBeNever()
})
