import type {
  ActionArgs,
  ComponentLoaderArgs,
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

  type Loader = Parameters<Module['loader']>[0]
  type Selector = Parameters<Module['select']>[1]

  expectTypeOf<Loader>().toEqualTypeOf<ComponentLoaderArgs<Inputs>>()
  expectTypeOf<Loader['props']>().toEqualTypeOf<Selector['props']>()
  expectTypeOf<Selector['loaderData']>().toEqualTypeOf<Props['loaderData']>()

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

test('component loaders add caller props to the same request and default store as route loaders', () => {
  type Loader = ComponentLoaderArgs<Inputs>

  expectTypeOf<Loader['props']>().toEqualTypeOf<Inputs>()
  expectTypeOf<Loader['store']>().toEqualTypeOf<LoaderArgs['store']>()
  expectTypeOf<Loader['request']>().toEqualTypeOf<Request>()
  expectTypeOf<Loader['context']>().toEqualTypeOf<RequestContext>()
  expectTypeOf<ComponentProps<Module, Inputs>>().not.toHaveProperty('context')
})

test('component loaders require an object of caller inputs', () => {
  // @ts-expect-error Even a component with no caller fields declares its inputs as {}.
  expectTypeOf<ComponentLoaderArgs>()
  // @ts-expect-error The loader receives a props object, even for a single ID.
  expectTypeOf<ComponentLoaderArgs<string>>()

  type Props = ComponentLoaderArgs<Inputs>['props']
  expectTypeOf<{}>().not.toExtend<Props>()
  expectTypeOf<{ projectId: number }>().not.toExtend<Props>()
  expectTypeOf<Props>().not.toHaveProperty('loaderData')
})

test('the same caller inputs reach the loader, selector, view and fallbacks', () => {
  type Inputs = { projectId: string; error: string }
  type Loader = ComponentLoaderArgs<Inputs, AppStore>

  expectTypeOf<Loader['props']>().toEqualTypeOf<Inputs>()
  expectTypeOf<Loader['store']>().toEqualTypeOf<AppStore>()
  expectTypeOf<SelectArgs<Module, Inputs>['props']>().toEqualTypeOf<Inputs>()
  expectTypeOf<SelectArgs<Module, Inputs>>().not.toHaveProperty('routeData')
  expectTypeOf<ComponentProps<Module, Inputs>['error']>().toEqualTypeOf<string>()

  // Only the ErrorBoundary replaces the caller's error field with Waypoint's failure.
  expectTypeOf<PendingProps<Inputs>['error']>().toEqualTypeOf<string>()
  expectTypeOf<ErrorBoundaryProps<Inputs>['projectId']>().toEqualTypeOf<string>()
  expectTypeOf<ErrorBoundaryProps<Inputs>['error']>().toEqualTypeOf<{ readonly message: string }>()
  expectTypeOf<ErrorBoundaryProps<Inputs>['retry']>().toEqualTypeOf<(() => void) | undefined>()
})

test('routes and components ignore schema-shaped exports when inferring URL inputs', () => {
  type Fields = 'params' | 'search'
  type Schemas = { params: z.ZodNumber; search: z.ZodDate }
  type Raw = {
    params: Readonly<Record<string, string | undefined>>
    search: Readonly<Record<string, string | readonly string[] | undefined>>
  }

  expectTypeOf<Pick<LoaderArgs, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<ActionArgs, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<RequestMiddlewareArgs<Schemas>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<SelectArgs<Schemas>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<RouteProps<Schemas>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<PendingProps>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<ErrorBoundaryProps, Fields>>().toEqualTypeOf<Raw>()

  expectTypeOf<Pick<ComponentLoaderArgs<Inputs, AppStore>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<SelectArgs<Schemas, Inputs>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<ComponentProps<Schemas, Inputs>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<PendingProps<Inputs>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<ErrorBoundaryProps<Inputs>, Fields>>().toEqualTypeOf<Raw>()

  // Components with no caller fields receive the same URL inputs.
  expectTypeOf<Pick<ComponentLoaderArgs<{}, AppStore>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<SelectArgs<Schemas, {}>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<ComponentProps<Schemas, {}>, Fields>>().toEqualTypeOf<Raw>()
  expectTypeOf<PendingProps<{}>>().toEqualTypeOf<Raw>()
  expectTypeOf<Pick<ErrorBoundaryProps<{}>, Fields>>().toEqualTypeOf<Raw>()
})

test('an ErrorBoundary can still narrow its caller fields after receiving the framework error', () => {
  type Inputs = { kind: 'project'; id: number; error: string } | { kind: 'team'; slug: string }
  type Fallback = ErrorBoundaryProps<Inputs>

  expectTypeOf<Extract<Fallback, { kind: 'project' }>['id']>().toEqualTypeOf<number>()
  expectTypeOf<Extract<Fallback, { kind: 'team' }>['slug']>().toEqualTypeOf<string>()
  expectTypeOf<Fallback['error']>().toEqualTypeOf<{ readonly message: string }>()
})

test('empty caller inputs distinguish component loaders and selectors from routes', () => {
  expectTypeOf<ComponentLoaderArgs<{}, AppStore>['props']>().toEqualTypeOf<{}>()
  expectTypeOf<SelectArgs<{}, {}>['props']>().toEqualTypeOf<{}>()
  expectTypeOf<SelectArgs<{}, {}>>().not.toHaveProperty('routeData')

  expectTypeOf<LoaderArgs>().not.toHaveProperty('props')
  expectTypeOf<SelectArgs<{}>>().toHaveProperty('routeData')
})

test('dictionary inputs preserve their value type', () => {
  type Counts = Record<string, number>
  interface DeclaredCounts {
    [name: string]: number
  }

  expectTypeOf<ComponentLoaderArgs<Counts, AppStore>['props']>().toEqualTypeOf<Counts>()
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
