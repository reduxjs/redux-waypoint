import type {
  ComponentProps,
  ErrorBoundaryProps,
  LoaderArgs,
  PendingProps,
  RequestContext,
  SelectArgs,
} from '@reduxjs/waypoint'
import type { JSX } from '@reduxjs/waypoint/jsx-runtime'
import type { StandardSchemaV1 } from '@standard-schema/spec'
import type { ReactElement, ReactNode } from 'react'

import type { AppStore } from '../fixtures/module-types/store-project'
import type { DiagnosticReason } from '../helpers/diagnostic'

import * as v from 'valibot'
import { expectTypeOf, test } from 'vitest'
import { z } from 'zod'

type Module = typeof import('../../../../test/type-boundaries/consumer/browser/project-card')
type Inputs = { projectId: string; options?: { labels?: readonly string[] } | undefined }

type InputIssue<M, Caller extends object> = DiagnosticReason<ComponentProps<M, Caller>>
type SchemaInputReason = 'Make the props schema input match the caller inputs, including optional and nested fields.'
type SchemaOutputReason =
  'Make the props schema output match the caller inputs. Apply defaults and transformations in the loader or view.'

test('component inputs stay distinct from the inferred raw and selected data', () => {
  type Props = Parameters<Module['default']>[0]

  expectTypeOf<Props>().toEqualTypeOf<ComponentProps<Module, Inputs>>()
  expectTypeOf<Props['data']>().toEqualTypeOf<{ heading: string; count: number }>()
  expectTypeOf<Props['loaderData']>().toEqualTypeOf<{ title: Promise<string>; count: number }>()

  expectTypeOf<LoaderArgs<Module, unknown, Inputs>['props']>().toEqualTypeOf<Inputs>()
  expectTypeOf<SelectArgs<Module, Inputs>['props']>().toEqualTypeOf<Inputs>()

  expectTypeOf<
    InputIssue<Module, { retry: boolean }>
  >().toEqualTypeOf<'Remove "retry" from the caller inputs. Waypoint supplies this prop.'>()
  expectTypeOf<
    InputIssue<Module, { data: number }>
  >().toEqualTypeOf<'Remove "data" from the caller inputs. Waypoint supplies this prop.'>()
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

  expectTypeOf<
    InputIssue<Module, { children: string }>
  >().toEqualTypeOf<'Declare children beside ComponentProps, outside the caller inputs.'>()
})

test('component loaders read the request context of the document that renders them', () => {
  expectTypeOf<LoaderArgs<Module, unknown, Inputs>['context']>().toEqualTypeOf<RequestContext>()
  expectTypeOf<ComponentProps<Module, Inputs>>().not.toHaveProperty('context')
})

/** The same component, loadable from the browser with a `props` schema. */
type WithProps<Schema> = Module & { props: Schema }

test('a props schema that accepts exactly the declared inputs keeps the component props', () => {
  type Admitting = WithProps<StandardSchemaV1<Inputs>>

  expectTypeOf<ComponentProps<Admitting, Inputs>['projectId']>().toEqualTypeOf<string>()
  expectTypeOf<ComponentProps<Admitting, Inputs>['data']>().toEqualTypeOf<{ heading: string; count: number }>()
})

test('a props schema whose output differs from the declared inputs reports an output mismatch', () => {
  type Optional = { projectId: string; limit?: number }
  type Defaulting = StandardSchemaV1<{ projectId: string; limit?: number | undefined }, Required<Optional>>

  expectTypeOf<
    InputIssue<WithProps<StandardSchemaV1<Inputs, { projectId: number }>>, Inputs>
  >().toEqualTypeOf<SchemaOutputReason>()
  expectTypeOf<InputIssue<WithProps<Defaulting>, Optional>>().toEqualTypeOf<SchemaOutputReason>()

  const zodDefault = z.object({ projectId: z.string(), limit: z.number().default(10) })
  const zodTransform = z.object({ projectId: z.string().transform(Number) })
  const valibotDefault = v.object({ projectId: v.string(), limit: v.optional(v.number(), 10) })

  expectTypeOf<InputIssue<WithProps<typeof zodDefault>, Optional>>().toEqualTypeOf<SchemaOutputReason>()
  expectTypeOf<InputIssue<WithProps<typeof zodTransform>, { projectId: string }>>().toEqualTypeOf<SchemaOutputReason>()
  expectTypeOf<DiagnosticReason<ComponentProps<WithProps<typeof zodTransform>>>>().toEqualTypeOf<SchemaOutputReason>()
  expectTypeOf<InputIssue<WithProps<typeof valibotDefault>, Optional>>().toEqualTypeOf<SchemaOutputReason>()
})

test('a props schema that may change a value without changing its type passes the type check', () => {
  // Waypoint rejects the changed props when it validates them. See component-loaders.test.ts.
  const trimming = z.object({ projectId: z.string().trim() })
  const coercing = z.object({ limit: z.coerce.number<number>() })

  expectTypeOf<ComponentProps<WithProps<typeof trimming>, { projectId: string }>>().toHaveProperty('projectId')
  expectTypeOf<ComponentProps<WithProps<typeof coercing>, { limit: number }>>().toHaveProperty('limit')
})

test('a props schema whose input disagrees with the declared inputs reports an input mismatch', () => {
  // Callers may pass any project ID, and the schema accepts only two of them.
  type Narrower = WithProps<StandardSchemaV1<{ projectId: 'alpha' | 'beta' }>>
  // The schema accepts numeric IDs that the component never declared.
  type Broader = WithProps<StandardSchemaV1<{ projectId: string | number }>>
  type Unrelated = WithProps<StandardSchemaV1<{ slug: string }>>

  expectTypeOf<InputIssue<Narrower, Inputs>>().toEqualTypeOf<SchemaInputReason>()
  expectTypeOf<InputIssue<Broader, Inputs>>().toEqualTypeOf<SchemaInputReason>()
  expectTypeOf<InputIssue<Unrelated, Inputs>>().toEqualTypeOf<SchemaInputReason>()
  expectTypeOf<
    InputIssue<WithProps<{ projectId: string }>, Inputs>
  >().toEqualTypeOf<'Export props as a Standard Schema that validates the caller inputs.'>()
})

test('a props schema with optional fields admits declared optional inputs', () => {
  type Optional = { projectId: string; limit?: number; filter?: { labels?: readonly string[] } }
  type OptionalLabels = { projectId: string; labels?: readonly string[] }
  // Schema libraries add `undefined` to optional fields, which the declared inputs leave out.
  type SchemaInput = { projectId: string; limit?: number | undefined; filter?: { labels?: string[] | undefined } }
  type Admitting = WithProps<StandardSchemaV1<SchemaInput>>
  type RequiresLimit = WithProps<StandardSchemaV1<{ projectId: string; limit: number }>>

  expectTypeOf<ComponentProps<Admitting, Optional>>().toHaveProperty('projectId')
  expectTypeOf<ComponentProps<Admitting, Optional>['limit']>().toEqualTypeOf<number | undefined>()
  expectTypeOf<InputIssue<RequiresLimit, Optional>>().toEqualTypeOf<SchemaInputReason>()

  // zod's `.optional()` and valibot's `v.optional(x)` leave both the input and the output optional.
  const zodOptional = z.object({ projectId: z.string(), limit: z.number().optional() })
  const valibotOptional = v.object({ projectId: v.string(), labels: v.optional(v.array(v.string())) })

  expectTypeOf<ComponentProps<WithProps<typeof zodOptional>, Omit<Optional, 'filter'>>>().toHaveProperty('projectId')
  expectTypeOf<ComponentProps<WithProps<typeof valibotOptional>, OptionalLabels>>().toHaveProperty('projectId')
})

test('a props schema that removes a key the declared inputs allow reports an input mismatch', () => {
  type WithLimit = { projectId: string; limit?: number }
  type WithFilter = { filter?: { labels: readonly string[]; limit?: number } }

  // zod's and valibot's `object` remove keys they don't declare, so passing `limit` would always fail.
  const zodWithoutLimit = z.object({ projectId: z.string() })
  const valibotWithoutLimit = v.object({ projectId: v.string() })
  const zodNestedWithoutLimit = z.object({ filter: z.object({ labels: z.array(z.string()) }).optional() })

  expectTypeOf<InputIssue<WithProps<typeof zodWithoutLimit>, WithLimit>>().toEqualTypeOf<SchemaInputReason>()
  expectTypeOf<InputIssue<WithProps<typeof valibotWithoutLimit>, WithLimit>>().toEqualTypeOf<SchemaInputReason>()
  expectTypeOf<InputIssue<WithProps<typeof zodNestedWithoutLimit>, WithFilter>>().toEqualTypeOf<SchemaInputReason>()
  expectTypeOf<
    InputIssue<WithProps<StandardSchemaV1<{ projectId: string }>>, WithLimit>
  >().toEqualTypeOf<SchemaInputReason>()
})

test('schema comparison keeps optional fields paired with their union branches', () => {
  type Project = { kind: 'project'; id: string }
  type Team = { kind: 'team'; slug: string }
  type Inputs = (Project & { note?: string }) | Team
  type MovedNote = Project | (Team & { note?: string })

  // The possible field names are the same, but only a project may supply a note.
  type Mismatch = { props: StandardSchemaV1<Inputs, MovedNote> }
  expectTypeOf<DiagnosticReason<ComponentProps<Mismatch>>>().toEqualTypeOf<SchemaOutputReason>()
  expectTypeOf<InputIssue<{ props: StandardSchemaV1<Project | Team> }, Inputs>>().toEqualTypeOf<SchemaInputReason>()
})

test('the props schema supplies inputs to the loader, selector, view and fallbacks', () => {
  const props = v.strictObject({ projectId: v.string(), error: v.string() })
  type Card = { props: typeof props }
  type Loader = LoaderArgs<Card, AppStore>
  type Inputs = { projectId: string; error: string }

  expectTypeOf<Loader['props']>().toEqualTypeOf<Inputs>()
  expectTypeOf<Loader['store']>().toEqualTypeOf<AppStore>()
  expectTypeOf<SelectArgs<Card>['props']>().toEqualTypeOf<Inputs>()
  expectTypeOf<SelectArgs<Card>>().not.toHaveProperty('routeData')
  expectTypeOf<ComponentProps<Card>['error']>().toEqualTypeOf<string>()

  // Only the ErrorBoundary replaces the caller's error field with Waypoint's failure.
  expectTypeOf<PendingProps<Card>['error']>().toEqualTypeOf<string>()
  expectTypeOf<ErrorBoundaryProps<Card>['projectId']>().toEqualTypeOf<string>()
  expectTypeOf<ErrorBoundaryProps<Card>['error']>().toEqualTypeOf<{ readonly message: string }>()
  expectTypeOf<ErrorBoundaryProps<Card>['retry']>().toEqualTypeOf<(() => void) | undefined>()
})

test('an ErrorBoundary can still narrow its caller fields after receiving the framework error', () => {
  type Inputs = { kind: 'project'; id: number; error: string } | { kind: 'team'; slug: string }
  type Fallback = ErrorBoundaryProps<{ props: StandardSchemaV1<Inputs> }>
  expectTypeOf<Extract<Fallback, { kind: 'project' }>['id']>().toEqualTypeOf<number>()
  expectTypeOf<Extract<Fallback, { kind: 'team' }>['slug']>().toEqualTypeOf<string>()
  expectTypeOf<Fallback['error']>().toEqualTypeOf<{ readonly message: string }>()
})

test('ordinary, strict and loose empty schemas all accept inferred and explicit empty inputs', () => {
  const zod = z.object({})
  const zodStrict = z.strictObject({})
  const zodLoose = z.looseObject({})
  const valibot = v.object({})
  const valibotStrict = v.strictObject({})
  const valibotLoose = v.looseObject({})

  type Empty = ComponentProps<{}, {}>
  type BothForms<Schema> = ComponentProps<{ props: Schema }> & ComponentProps<{ props: Schema }, {}>
  expectTypeOf<Empty>().toExtend<BothForms<typeof zod>>()
  expectTypeOf<Empty>().toExtend<BothForms<typeof zodStrict>>()
  expectTypeOf<Empty>().toExtend<BothForms<typeof zodLoose>>()
  expectTypeOf<Empty>().toExtend<BothForms<typeof valibot>>()
  expectTypeOf<Empty>().toExtend<BothForms<typeof valibotStrict>>()
  expectTypeOf<Empty>().toExtend<BothForms<typeof valibotLoose>>()

  // The libraries give empty loose objects a string index. Neither loader can assume a named field.
  expectTypeOf<keyof LoaderArgs<{ props: typeof zodLoose }>['props']>().toBeNever()
  expectTypeOf<keyof LoaderArgs<{ props: typeof valibotLoose }>['props']>().toBeNever()
})

test('a component props schema must validate an object of fields', () => {
  const text = z.string()
  const array = v.array(v.string())
  type Reason = 'Declare caller inputs as a JSON object. Use JSON values for its fields and array items.'
  expectTypeOf<DiagnosticReason<ComponentProps<{ props: typeof text }>>>().toEqualTypeOf<Reason>()
  expectTypeOf<DiagnosticReason<ComponentProps<{ props: typeof array }>>>().toEqualTypeOf<Reason>()
})

test('loose object schemas infer the named fields and preserve their optionality', () => {
  const zod = z.looseObject({ project: z.string(), count: z.number().optional() })
  const valibot = v.looseObject({ project: v.string(), count: v.optional(v.number()) })
  type Fields = { project: string; count?: number | undefined }

  expectTypeOf<LoaderArgs<{ props: typeof zod }>['props']>().toEqualTypeOf<Fields>()
  expectTypeOf<LoaderArgs<{ props: typeof valibot }>['props']>().toEqualTypeOf<Fields>()
  expectTypeOf<ComponentProps<{ props: typeof zod }>['count']>().toEqualTypeOf<number | undefined>()
  expectTypeOf<ComponentProps<{ props: typeof valibot }>['count']>().toEqualTypeOf<number | undefined>()
})

test('a dictionary schema admits arbitrary caller fields of its declared value type', () => {
  const zod = z.record(z.string(), z.number())
  const valibot = v.record(v.string(), v.number())
  type Counts = Record<string, number>
  interface DeclaredCounts {
    [name: string]: number
  }

  expectTypeOf<LoaderArgs<{ props: typeof zod }>['props']>().toEqualTypeOf<Counts>()
  expectTypeOf<LoaderArgs<{ props: typeof valibot }>['props']>().toEqualTypeOf<Counts>()
  expectTypeOf<ComponentProps<{ props: typeof zod }>['completed']>().toEqualTypeOf<number>()
  expectTypeOf<ComponentProps<{ props: typeof valibot }, Counts>['completed']>().toEqualTypeOf<number>()
  expectTypeOf<ComponentProps<{ props: typeof zod }, DeclaredCounts>['completed']>().toEqualTypeOf<number>()
  // An empty caller record and a numeric dictionary admit different JSX fields.
  expectTypeOf<InputIssue<{ props: typeof zod }, {}>>().toEqualTypeOf<SchemaInputReason>()
})

test('a reserved field in any union branch is rejected with inferred or explicit inputs', () => {
  const props = z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('project'), id: z.string() }),
    z.looseObject({ kind: z.literal('archive'), data: z.number().optional() }),
  ])
  type WithReserved = { kind: 'project'; id: string } | { kind: 'archive'; data?: number }
  type WithoutReserved = { kind: 'project'; id: string } | { kind: 'archive' }
  type Reason = 'Remove "data" from the caller inputs. Waypoint supplies this prop.'

  expectTypeOf<InputIssue<{}, WithReserved>>().toEqualTypeOf<Reason>()
  expectTypeOf<DiagnosticReason<ComponentProps<{ props: typeof props }>>>().toEqualTypeOf<Reason>()
  expectTypeOf<InputIssue<{ props: typeof props }, WithoutReserved>>().toEqualTypeOf<Reason>()
  type ChangedOutput = { props: StandardSchemaV1<WithoutReserved, WithReserved> }
  expectTypeOf<DiagnosticReason<ComponentProps<ChangedOutput>>>().toEqualTypeOf<Reason>()
})

test('a typed index signature cannot hide a reserved field declared by the schema', () => {
  const props = z.object({ retry: z.string() }).catchall(z.string())
  type Reason = 'Remove "retry" from the caller inputs. Waypoint supplies this prop.'

  expectTypeOf<DiagnosticReason<ComponentProps<{ props: typeof props }>>>().toEqualTypeOf<Reason>()
  expectTypeOf<InputIssue<{ props: typeof props }, Record<string, string>>>().toEqualTypeOf<Reason>()
})
