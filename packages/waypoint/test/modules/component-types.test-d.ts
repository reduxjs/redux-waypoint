import type {
  ActionArgs,
  ComponentProps,
  ErrorBoundaryProps,
  LoaderArgs,
  PendingProps,
  RequestContext,
  RequestMiddlewareArgs,
  RouteProps,
  SelectArgs,
} from '@reduxjs/waypoint'
import type { JSX } from '@reduxjs/waypoint/jsx-runtime'
import type { ReactElement, ReactNode } from 'react'
import type { z } from 'zod'

import type { AppStore } from '../fixtures/module-types/store-project'
import type { DiagnosticReason } from '../helpers/diagnostic'

import { expectTypeOf, test } from 'vitest'

type Module = typeof import('../../../../test/type-boundaries/consumer/browser/project-card')
type Inputs = { projectId: string; options?: { labels?: readonly string[] } | undefined }

type InputIssue<M, Caller extends object> = DiagnosticReason<ComponentProps<M, Caller>>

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

test('the same caller inputs reach the loader, selector, view and fallbacks', () => {
  type Inputs = { projectId: string; error: string }
  type Loader = LoaderArgs<Module, AppStore, Inputs>

  expectTypeOf<Loader['props']>().toEqualTypeOf<Inputs>()
  expectTypeOf<Loader['store']>().toEqualTypeOf<AppStore>()
  expectTypeOf<SelectArgs<Module, Inputs>['props']>().toEqualTypeOf<Inputs>()
  expectTypeOf<SelectArgs<Module, Inputs>>().not.toHaveProperty('routeData')
  expectTypeOf<ComponentProps<Module, Inputs>['error']>().toEqualTypeOf<string>()

  // Only the ErrorBoundary replaces the caller's error field with Waypoint's failure.
  expectTypeOf<PendingProps<Module, Inputs>['error']>().toEqualTypeOf<string>()
  expectTypeOf<ErrorBoundaryProps<Module, Inputs>['projectId']>().toEqualTypeOf<string>()
  expectTypeOf<ErrorBoundaryProps<Module, Inputs>['error']>().toEqualTypeOf<{ readonly message: string }>()
  expectTypeOf<ErrorBoundaryProps<Module, Inputs>['retry']>().toEqualTypeOf<(() => void) | undefined>()
})

test('routes and components ignore schema-shaped exports when inferring URL inputs', () => {
  type Fields = 'params' | 'search'
  type Schemas = { params: z.ZodNumber; search: z.ZodDate }
  type Raw = {
    params: Readonly<Record<string, string | undefined>>
    search: Readonly<Record<string, string | readonly string[] | undefined>>
  }

  expectTypeOf<Pick<LoaderArgs<Schemas>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<ActionArgs<Schemas>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<RequestMiddlewareArgs<Schemas>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<SelectArgs<Schemas>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<RouteProps<Schemas>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<PendingProps<Schemas>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<ErrorBoundaryProps<Schemas>, Fields>>().toEqualTypeOf<Raw>()

  expectTypeOf<Pick<LoaderArgs<Schemas, AppStore, Inputs>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<SelectArgs<Schemas, Inputs>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<ComponentProps<Schemas, Inputs>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<PendingProps<Schemas, Inputs>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<ErrorBoundaryProps<Schemas, Inputs>, Fields>>().toEqualTypeOf<Raw>()

  // An explicit empty caller record still selects the component form of every helper.
  expectTypeOf<Pick<LoaderArgs<Schemas, AppStore, {}>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<SelectArgs<Schemas, {}>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<ComponentProps<Schemas, {}>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<PendingProps<Schemas, {}>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<ErrorBoundaryProps<Schemas, {}>, Fields>>().toEqualTypeOf<Raw>()
})

test('an ErrorBoundary can still narrow its caller fields after receiving the framework error', () => {
  type Inputs = { kind: 'project'; id: number; error: string } | { kind: 'team'; slug: string }
  type Fallback = ErrorBoundaryProps<Module, Inputs>

  expectTypeOf<Extract<Fallback, { kind: 'project' }>['id']>().toEqualTypeOf<number>()
  expectTypeOf<Extract<Fallback, { kind: 'team' }>['slug']>().toEqualTypeOf<string>()
  expectTypeOf<Fallback['error']>().toEqualTypeOf<{ readonly message: string }>()
})

test('empty caller inputs distinguish component loaders and selectors from routes', () => {
  expectTypeOf<LoaderArgs<{}, AppStore, {}>['props']>().toEqualTypeOf<{}>()
  expectTypeOf<SelectArgs<{}, {}>['props']>().toEqualTypeOf<{}>()
  expectTypeOf<SelectArgs<{}, {}>>().not.toHaveProperty('routeData')

  expectTypeOf<LoaderArgs<{}>>().not.toHaveProperty('props')
  expectTypeOf<SelectArgs<{}>>().toHaveProperty('routeData')
})

test('dictionary inputs preserve their value type', () => {
  type Counts = Record<string, number>
  interface DeclaredCounts {
    [name: string]: number
  }

  expectTypeOf<LoaderArgs<{}, AppStore, Counts>['props']>().toEqualTypeOf<Counts>()
  expectTypeOf<ComponentProps<{}, Counts>['completed']>().toEqualTypeOf<number>()
  expectTypeOf<ComponentProps<{}, DeclaredCounts>['completed']>().toEqualTypeOf<number>()
})

test('a union branch or index signature cannot hide a declared reserved field', () => {
  type WithReserved = { kind: 'project'; id: string } | { kind: 'archive'; data?: number }
  type WithIndex = { [name: string]: string; retry: string }

  expectTypeOf<
    InputIssue<{}, WithReserved>
  >().toEqualTypeOf<'Remove "data" from the caller inputs. Waypoint supplies this prop.'>()
  expectTypeOf<
    InputIssue<{}, WithIndex>
  >().toEqualTypeOf<'Remove "retry" from the caller inputs. Waypoint supplies this prop.'>()
})

test('caller inputs must describe a serializable record', () => {
  type Reason = 'Declare caller inputs as a JSON object. Use JSON values for its fields and array items.'

  expectTypeOf<InputIssue<{}, readonly string[]>>().toEqualTypeOf<Reason>()
  expectTypeOf<InputIssue<{}, { options?: { format: () => string } }>>().toEqualTypeOf<Reason>()
  // The second branch is assignable to the first, but its extra field still travels to the server.
  expectTypeOf<InputIssue<{}, { id: string } | { id: string; since: Date }>>().toEqualTypeOf<Reason>()
})
