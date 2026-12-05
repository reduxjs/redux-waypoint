import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { WaypointOptions } from '../src'

import { expectTypeOf, test } from 'vitest'

type Project = typeof import('./fixtures/project')
type Index = typeof import('./fixtures/index')

test('a local loader alias and an extracted selector retain route module inference', () => {
  expectTypeOf<SelectArgs<Project>['loaderData']>().toEqualTypeOf<ReturnType<Project['loader']>>()
  expectTypeOf<RouteProps<Project>['data']>().toEqualTypeOf<{ heading: string }>()
  expectTypeOf<RouteProps<Index>['loaderData']>().toEqualTypeOf<{ name: string }>()
  expectTypeOf<RouteProps<Index>['data']>().toEqualTypeOf<{ heading: string }>()
})

test('reactive route props keep their locally inferred loader and selected fields', () => {
  type Page = typeof import('./fixtures/selection-page')
  type Layout = typeof import('./fixtures/selection-layout')
  type Inherited = typeof import('./fixtures/inherited-selection')

  expectTypeOf<RouteProps<Page>['loaderData']['first']>().toEqualTypeOf<Promise<string>>()
  expectTypeOf<RouteProps<Page>['data']['text']>().toEqualTypeOf<string>()
  expectTypeOf<RouteProps<Inherited>['data']>().toEqualTypeOf<RouteProps<Page>['data']>()
  expectTypeOf<RouteProps<Layout>['data']>().toEqualTypeOf<{ note: string; omitChild: boolean }>()
})

test('shared navigation modules infer destination data and raw deferred fields', () => {
  type Module = typeof import('./fixtures/navigation-route')

  expectTypeOf<RouteProps<Module>['data']['path']>().toEqualTypeOf<string>()
  expectTypeOf<RouteProps<Module>['loaderData']['detail']>().toEqualTypeOf<Promise<string>>()
})

test('the application middleware option names a module', () => {
  expectTypeOf<WaypointOptions['middleware']>().toEqualTypeOf<string | undefined>()
})
