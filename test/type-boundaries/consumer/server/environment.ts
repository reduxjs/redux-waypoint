import type { LoaderArgs, MiddlewareContext, RequestContext, RequestMiddlewareArgs } from '@reduxjs/waypoint'
import type { Platform } from 'waypoint-type-consumer/platform'

import type { Equal, Expect } from '../assert'
import type { AppStore } from './store'

type Module = typeof import('./project')

export type ServerPlatform = Platform

export type ServerEnvironment = [
  Expect<Equal<Platform, 'node'>>,
  Expect<Equal<ReturnType<AppStore['getState']>['compact'], boolean>>,
  Expect<Equal<LoaderArgs['request'], Request>>,
  Expect<Equal<ReturnType<LoaderArgs['store']['getState']>['waypoint']['pathname'], string>>,
  Expect<Equal<LoaderArgs['context'], RequestContext>>,
  Expect<Equal<RequestMiddlewareArgs<Module>['context'], MiddlewareContext>>,
  Expect<Equal<RequestMiddlewareArgs<Module>['params'], Readonly<Record<string, string | undefined>>>>,
  Expect<Equal<RequestMiddlewareArgs['request'], Request>>,
  Expect<Equal<ReturnType<Module['loader']>['session'], { id: string; name: string }>>,
]

// @ts-expect-error Only managed component loaders receive caller props.
export type RouteCaller = LoaderArgs['props']

// @ts-expect-error An SSR loader cannot access a browser document.
export type MissingDocument = typeof document

// @ts-expect-error Importing the package alone does not install the application namespaces.
export type AppNamespace = Route.Props
