import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'

import { expectTypeOf, test } from 'vitest'

type Project = typeof import('./fixtures/project')
type Index = typeof import('./fixtures/index')

test('a local loader alias and an extracted selector retain route module inference', () => {
  expectTypeOf<SelectArgs<Project>['loaderData']>().toEqualTypeOf<ReturnType<Project['loader']>>()
  expectTypeOf<RouteProps<Project>['data']>().toEqualTypeOf<{ heading: string }>()
  expectTypeOf<RouteProps<Index>['loaderData']>().toEqualTypeOf<{ name: string }>()
  expectTypeOf<RouteProps<Index>['data']>().toEqualTypeOf<{ heading: string }>()
})
