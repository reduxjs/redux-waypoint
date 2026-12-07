import type { ComponentProps, LoaderArgs, RequestContext, SelectArgs } from '@reduxjs/waypoint'
import type { StandardSchemaV1 } from '@standard-schema/spec'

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

/** The same component, loadable from the browser with a `props` schema. */
type WithProps<Schema> = Module & { props: Schema }

test('a props schema that accepts exactly the declared inputs keeps the component props', () => {
  type Admitting = WithProps<StandardSchemaV1<Inputs>>

  expectTypeOf<ComponentProps<Admitting, Inputs>>().not.toBeNever()
  expectTypeOf<ComponentProps<Admitting, Inputs>['projectId']>().toEqualTypeOf<string>()
  expectTypeOf<ComponentProps<Admitting, Inputs>['data']>().toEqualTypeOf<{ heading: string; count: number }>()
})

test('a props schema only admits props, so its output never changes what the component receives', () => {
  type Transforming = WithProps<StandardSchemaV1<Inputs, { projectId: number }>>

  expectTypeOf<ComponentProps<Transforming, Inputs>['projectId']>().toEqualTypeOf<string>()
  expectTypeOf<LoaderArgs<Transforming, unknown, Inputs>['props']>().toEqualTypeOf<Inputs>()
  expectTypeOf<SelectArgs<Transforming, Inputs>['props']>().toEqualTypeOf<Inputs>()
})

test('a props schema whose input disagrees with the declared inputs gives never', () => {
  // Callers may pass any project ID, and the schema accepts only two of them.
  type Narrower = WithProps<StandardSchemaV1<{ projectId: 'alpha' | 'beta' }>>
  // The schema accepts numeric IDs that the component never declared.
  type Broader = WithProps<StandardSchemaV1<{ projectId: string | number }>>
  type Unrelated = WithProps<StandardSchemaV1<{ slug: string }>>

  expectTypeOf<ComponentProps<Narrower, Inputs>>().toBeNever()
  expectTypeOf<ComponentProps<Broader, Inputs>>().toBeNever()
  expectTypeOf<ComponentProps<Unrelated, Inputs>>().toBeNever()
  expectTypeOf<ComponentProps<WithProps<{ projectId: string }>, Inputs>>().toBeNever()
})

test('a props schema with optional fields admits declared optional inputs', () => {
  type Optional = { projectId: string; limit?: number; filter?: { labels?: readonly string[] } }
  // Schema libraries add `undefined` to optional fields, which the declared inputs leave out.
  type SchemaInput = { projectId: string; limit?: number | undefined; filter?: { labels?: string[] | undefined } }
  type Admitting = WithProps<StandardSchemaV1<SchemaInput>>
  type RequiresLimit = WithProps<StandardSchemaV1<{ projectId: string; limit: number }>>

  expectTypeOf<ComponentProps<Admitting, Optional>>().not.toBeNever()
  expectTypeOf<ComponentProps<Admitting, Optional>['limit']>().toEqualTypeOf<number | undefined>()
  expectTypeOf<ComponentProps<RequiresLimit, Optional>>().toBeNever()
})
