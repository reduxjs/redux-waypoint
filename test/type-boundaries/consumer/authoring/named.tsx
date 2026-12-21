import type { RouteData } from '@reduxjs/waypoint'

import type { Equal, Expect } from '../assert.js'
import type { Route as Report } from './routes/report.js'

import { useRouteData } from '@reduxjs/waypoint'

type Todos = RouteData<typeof import('./routes/todos.js')>

export function select(_state: unknown, { routeData, read }: Report.SelectArgs) {
  const todos = routeData('todos')

  // @ts-expect-error Only the view can read the ancestor's projection.
  void todos.data
  // @ts-expect-error Selectors must name a registered route.
  routeData('todo')
  // @ts-expect-error Patterns still require a module type.
  routeData('/todos')

  return { todos, count: read(todos.loaderData.count) }
}

export type Raw = Expect<Equal<ReturnType<typeof select>['todos'], Omit<Todos, 'data'>>>
export type Count = Expect<Equal<ReturnType<typeof select>['count'], number>>

export function useTodos() {
  return useRouteData('todos')
}

type Lookup = ReturnType<typeof useTodos>
export type Named = Expect<Equal<Lookup, Todos>>
export type Deferred = Expect<Equal<Lookup['loaderData']['count'], Promise<number>>>
export type Heading = Expect<Equal<Lookup['data']['heading'], string>>
export type Params = Expect<Equal<Lookup['params']['id'], string | undefined>>
export type Search = Expect<Equal<Lookup['search']['filter'], string | readonly string[] | undefined>>

export function useReport(id: string) {
  // @ts-expect-error A runtime string does not identify a registered module.
  useRouteData(id)
  // @ts-expect-error Misspelled route ID.
  useRouteData('reports')
  // @ts-expect-error Naming a module explicitly requires an absolute pattern.
  useRouteData<typeof import('./routes/report.js')>('report')

  return useRouteData('report').data.report.title
}

// @ts-expect-error A managed component selector has no route lookup.
export type ComponentLookup = Component.SelectArgs['routeData']

export type Title = Expect<Equal<ReturnType<typeof useReport>, string>>
