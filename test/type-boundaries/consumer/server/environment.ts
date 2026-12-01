import type { LoaderArgs } from '@reduxjs/waypoint'
import type { Platform } from 'waypoint-type-consumer/platform'

import type { Equal, Expect } from '../assert'
import type { AppStore } from './store'

type Module = typeof import('./project')

export type ServerPlatform = Platform

export type ServerEnvironment = [
  Expect<Equal<Platform, 'node'>>,
  Expect<Equal<ReturnType<AppStore['getState']>['compact'], boolean>>,
  Expect<Equal<LoaderArgs<Module>['request'], Request>>,
  Expect<Equal<ReturnType<LoaderArgs<Module>['store']['getState']>['waypoint']['pathname'], string>>,
]

// @ts-expect-error An SSR loader cannot access a browser document.
export type MissingDocument = typeof document
