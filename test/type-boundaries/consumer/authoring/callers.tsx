import type { NamedRouteModules, Register, ResponseRecord, RouteProps } from '@reduxjs/waypoint'

import type { Equal, Expect } from '../assert.js'
import type { Component as Product } from './components/card.js'
import type { Component as PriceTypes } from './components/price.js'
import type { Route as Report } from './routes/report.js'
import type { Route as Todos } from './routes/todos.js'

import Badge from './components/badge.js'
import Card from './components/card.js'
import Price from './components/price.js'

// A second augmentation sees the same namespace and can use the generated aliases.
declare module './routes/todos.js' {
  namespace Route {
    type Heading = Props['data']['heading']
  }
}

export type Heading = Expect<Equal<Todos.Heading, string>>
// @ts-expect-error A merged namespace belongs to one module.
export type ReportHeading = Report.Heading

export type Names = Expect<Equal<keyof NamedRouteModules, 'todos' | 'report'>>
export type Named = Expect<Equal<NamedRouteModules['todos'], typeof import('./routes/todos.js')>>
export type Unregistered = Expect<Equal<keyof Register, never>>
export type SetDone = Expect<
  Equal<Todos.Action<'setDone'>, RouteProps<NamedRouteModules['todos']>['actions']['setDone']>
>
export type ActionResult = Expect<
  Equal<Extract<Awaited<ReturnType<Todos.Action<'setDone'>>>, { status: 'success' }>['data'], { updated: boolean }>
>
export type Selected = Expect<Equal<Todos.Props['data'], { heading: string; total: number; later: boolean }>>
export type Deferred = Expect<Equal<Todos.SelectArgs['loaderData']['count'], Promise<number>>>
export type ReportData = Expect<Equal<Report.Props['data'], { report: { title: string; count: Promise<number> } }>>
// @ts-expect-error The other route's actions aren't available here.
export type NoActions = Report.Action<'setDone'>

// @ts-expect-error A component loader cannot use a route response.
export type ComponentResponse = Product.Props<() => ResponseRecord<{ title: string }>>['data']['title']
// @ts-expect-error Caller fields are flat in the view. Only loaders and selectors get a props object.
export type NestedProps = Product.Props['props']

export type ProductId = Expect<Equal<Product.LoaderArgs['props']['productId'], string>>
export type PriceInputs = Expect<Equal<PriceTypes.LoaderArgs['props'], { amount: number }>>
export type Label = Expect<Equal<Product.Props['data'], { label: string }>>

void (<Card productId="1" />)
void (<Price amount={1} />)
void (<Badge />)
// @ts-expect-error Required caller inputs are checked.
void (<Card />)
// @ts-expect-error Input types are local to the module.
void (<Price amount="1" />)
// @ts-expect-error No Inputs means no caller fields.
void (<Badge productId="1" />)
// @ts-expect-error Even a spread cannot supply injected fields.
void (<Card {...{ productId: '1', data: { label: '' } }} />)
// @ts-expect-error Callers cannot supply deferred fields.
void (<Price amount={1} loaderData={{}} />)
// @ts-expect-error No Node ambient types in the application.
void process.pid
