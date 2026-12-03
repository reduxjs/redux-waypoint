import type { LoaderArgs } from '@reduxjs/waypoint'

import { defineStore } from '@reduxjs/waypoint'
import { expectTypeOf, test } from 'vitest'

import { prepareStore } from '../../src/store'
import { createDocumentHandler } from '../fixtures/document'
import { readVisits, visits } from '../fixtures/visits'

test('the request store infers both reducer states, thunks, and middleware dispatch extensions', () => {
  const createStore = prepareStore({
    reducer: { visits: visits.reducer },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(readVisits),
  })
  const store = createStore({ pathname: '/', pattern: '/' })

  expectTypeOf(store.getState().visits).toEqualTypeOf<number>()
  expectTypeOf(store.getState().waypoint.pathname).toEqualTypeOf<string>()
  expectTypeOf(store.dispatch('readVisits')).toEqualTypeOf<number>()

  const count = store.dispatch((dispatch, getState) => {
    dispatch(visits.actions.increment())

    return getState().visits
  })

  expectTypeOf(count).toEqualTypeOf<number>()

  type AppStore = ReturnType<typeof createStore>
  const modules = {
    home: {
      loader: ({ store }: LoaderArgs<{}, AppStore>) => ({ visits: store.dispatch('readVisits') }),
      default: () => null,
    },
  }

  createDocumentHandler([], modules, createStore)
  // @ts-expect-error A loader that needs app middleware cannot use the default store.
  createDocumentHandler([], modules)

  const select = (state: ReturnType<AppStore['getState']>) => ({ count: state.visits })
  const selected = { home: { select, default: () => null } }

  createDocumentHandler([], selected, createStore)
  // @ts-expect-error This selector requires the application's visits reducer.
  createDocumentHandler([], selected)
})

test('the default request store exposes framework state and ordinary thunk dispatch', () => {
  const store = prepareStore()({ pathname: '/', pattern: '/' })
  const pathname = store.dispatch((_dispatch, getState) => getState().waypoint.pathname)

  expectTypeOf<LoaderArgs<{}>['store']>().toEqualTypeOf<typeof store>()
  expectTypeOf(pathname).toEqualTypeOf<string>()
  // @ts-expect-error Application state requires a configured reducer.
  expectTypeOf(store.getState().visits)
})

test('application store factories infer the state accepted during document restoration', () => {
  const factory = defineStore({ reducer: { visits: visits.reducer } })
  const route = { pathname: '/', pattern: '/' }
  const snapshot = factory(route).getState()

  expectTypeOf(factory(route, snapshot).getState().visits).toEqualTypeOf<number>()

  // @ts-expect-error The visits reducer requires a number in the preload.
  factory(route, { ...snapshot, visits: 'one' })
})
