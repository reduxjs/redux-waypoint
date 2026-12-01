import type { LoaderArgs } from '@reduxjs/waypoint'

import { configureStore } from '@reduxjs/toolkit'

type WaypointState = ReturnType<LoaderArgs<unknown>['store']['getState']>
const route = { pathname: '/', pattern: '/' } satisfies WaypointState['waypoint']

function reducer(state = { waypoint: route, compact: false }) {
  return state
}

export function createStore() {
  return configureStore({ reducer })
}

export type AppStore = ReturnType<typeof createStore>
