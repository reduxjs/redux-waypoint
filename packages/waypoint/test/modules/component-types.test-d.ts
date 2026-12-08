import type { ComponentProps, LoaderArgs, RequestContext, SelectArgs } from '@reduxjs/waypoint'
import type { JSX } from '@reduxjs/waypoint/jsx-runtime'
import type { StandardSchemaV1 } from '@standard-schema/spec'
import type { ReactElement, ReactNode } from 'react'

import * as v from 'valibot'
import { expectTypeOf, test } from 'vitest'
import { z } from 'zod'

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

test('a component that declares children receives them from its callers as content, never as an input', () => {
  type Caller<Props> = JSX.LibraryManagedAttributes<Module['default'], Props>
  type Props = ComponentProps<Module, Inputs>

  expectTypeOf<Caller<Props & { children: ReactNode }>['children']>().toEqualTypeOf<ReactNode>()
  expectTypeOf<Caller<Props & { children: ReactNode }>>().toHaveProperty('projectId')
  expectTypeOf<Caller<Props>>().not.toHaveProperty('children')

  // The view renders the content as it is, so children it would clone or call aren't accepted.
  expectTypeOf<Caller<Props & { children: ReactElement }>['children']>().toEqualTypeOf<undefined>()
  expectTypeOf<Caller<Props & { children: (count: number) => ReactNode }>['children']>().toEqualTypeOf<undefined>()

  expectTypeOf<ComponentProps<Module, { children: string }>>().toBeNever()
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

test('a props schema whose output differs from the declared inputs gives never', () => {
  type Optional = { projectId: string; limit?: number }
  type Defaulting = StandardSchemaV1<{ projectId: string; limit?: number | undefined }, Required<Optional>>

  expectTypeOf<ComponentProps<WithProps<StandardSchemaV1<Inputs, { projectId: number }>>, Inputs>>().toBeNever()
  expectTypeOf<ComponentProps<WithProps<Defaulting>, Optional>>().toBeNever()

  const zodDefault = z.object({ projectId: z.string(), limit: z.number().default(10) })
  const zodTransform = z.object({ projectId: z.string().transform(Number) })
  const valibotDefault = v.object({ projectId: v.string(), limit: v.optional(v.number(), 10) })

  expectTypeOf<ComponentProps<WithProps<typeof zodDefault>, Optional>>().toBeNever()
  expectTypeOf<ComponentProps<WithProps<typeof zodTransform>, { projectId: string }>>().toBeNever()
  expectTypeOf<ComponentProps<WithProps<typeof valibotDefault>, Optional>>().toBeNever()
})

test('a props schema that may change a value without changing its type passes the type check', () => {
  // Waypoint rejects the changed props when it validates them. See component-loaders.test.ts.
  const trimming = z.object({ projectId: z.string().trim() })
  const coercing = z.object({ limit: z.coerce.number<number>() })

  expectTypeOf<ComponentProps<WithProps<typeof trimming>, { projectId: string }>>().not.toBeNever()
  expectTypeOf<ComponentProps<WithProps<typeof coercing>, { limit: number }>>().not.toBeNever()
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
  type OptionalLabels = { projectId: string; labels?: readonly string[] }
  // Schema libraries add `undefined` to optional fields, which the declared inputs leave out.
  type SchemaInput = { projectId: string; limit?: number | undefined; filter?: { labels?: string[] | undefined } }
  type Admitting = WithProps<StandardSchemaV1<SchemaInput>>
  type RequiresLimit = WithProps<StandardSchemaV1<{ projectId: string; limit: number }>>

  expectTypeOf<ComponentProps<Admitting, Optional>>().not.toBeNever()
  expectTypeOf<ComponentProps<Admitting, Optional>['limit']>().toEqualTypeOf<number | undefined>()
  expectTypeOf<ComponentProps<RequiresLimit, Optional>>().toBeNever()

  // zod's `.optional()` and valibot's `v.optional(x)` leave both the input and the output optional.
  const zodOptional = z.object({ projectId: z.string(), limit: z.number().optional() })
  const valibotOptional = v.object({ projectId: v.string(), labels: v.optional(v.array(v.string())) })

  expectTypeOf<ComponentProps<WithProps<typeof zodOptional>, Omit<Optional, 'filter'>>>().not.toBeNever()
  expectTypeOf<ComponentProps<WithProps<typeof valibotOptional>, OptionalLabels>>().not.toBeNever()
})

test('a props schema that removes a key the declared inputs allow gives never', () => {
  type WithLimit = { projectId: string; limit?: number }
  type WithFilter = { filter?: { labels: readonly string[]; limit?: number } }

  // zod's and valibot's `object` remove keys they don't declare, so passing `limit` would always fail.
  const zodWithoutLimit = z.object({ projectId: z.string() })
  const valibotWithoutLimit = v.object({ projectId: v.string() })
  const zodNestedWithoutLimit = z.object({ filter: z.object({ labels: z.array(z.string()) }).optional() })

  expectTypeOf<ComponentProps<WithProps<typeof zodWithoutLimit>, WithLimit>>().toBeNever()
  expectTypeOf<ComponentProps<WithProps<typeof valibotWithoutLimit>, WithLimit>>().toBeNever()
  expectTypeOf<ComponentProps<WithProps<typeof zodNestedWithoutLimit>, WithFilter>>().toBeNever()
  expectTypeOf<ComponentProps<WithProps<StandardSchemaV1<{ projectId: string }>>, WithLimit>>().toBeNever()
})
