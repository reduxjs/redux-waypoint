import type { ComponentProps, LoaderArgs, RequestContext, SelectArgs } from '@reduxjs/waypoint'

import { expectTypeOf, test } from 'vitest'

type Module = typeof import('../../../../test/type-boundaries/consumer/browser/project-card')
type Inputs = { projectId: string; options?: { labels?: readonly string[] } | undefined }

test('component inputs stay distinct from the inferred raw and selected data', () => {
  type Props = Parameters<Module['default']>[0]

  expectTypeOf<Props>().toEqualTypeOf<ComponentProps<Module, Inputs>>()
  expectTypeOf<Props['data']>().toEqualTypeOf<{ heading: string; count: number }>()
  expectTypeOf<Props['loaderData']>().toEqualTypeOf<{ title: Promise<string>; count: number }>()

  expectTypeOf<LoaderArgs<Module, unknown, Inputs>['props']>().toEqualTypeOf<Inputs>()
  expectTypeOf<SelectArgs<Module, Inputs>['props']>().toEqualTypeOf<Inputs>()

  expectTypeOf<ComponentProps<Module, { retry: boolean }>>().toBeNever()
  expectTypeOf<ComponentProps<Module, { data: number }>>().toBeNever()
})

test('component loaders read the request context of the document that renders them', () => {
  expectTypeOf<LoaderArgs<Module, unknown, Inputs>['context']>().toEqualTypeOf<RequestContext>()
  expectTypeOf<ComponentProps<Module, Inputs>>().not.toHaveProperty('context')
})
