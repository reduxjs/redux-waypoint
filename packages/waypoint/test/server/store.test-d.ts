import type { SerializedError, ThunkMiddleware, Tuple, UnknownAction } from '@reduxjs/toolkit'
import type { LoaderArgs, RequestContext, RouteState } from '@reduxjs/waypoint'

import { createApi as createCoreApi, fakeBaseQuery } from '@reduxjs/toolkit/query'
import { createApi as createReactApi } from '@reduxjs/toolkit/query/react'
import { createContextKey, defineStore, requestContext } from '@reduxjs/waypoint'
import { expectTypeOf, test } from 'vitest'

import { createDocumentHandler } from '../fixtures/document'
import { readVisits, visits } from '../fixtures/visits'

test('the request store infers both reducer states, thunks, and middleware dispatch extensions', () => {
  const createStore = defineStore({
    reducer: { visits: visits.reducer },
    middleware: (getDefaultMiddleware) => getDefaultMiddleware().concat(readVisits),
  })
  const store = createStore({ pathname: '/', pattern: '/' })

  expectTypeOf(store.getState().visits).toEqualTypeOf<number>()
  expectTypeOf(store.getState().waypoint.pathname).toEqualTypeOf<string>()
  expectTypeOf(store.dispatch('readVisits')).toEqualTypeOf<number>()

  const count = store.dispatch((dispatch, getState, extra) => {
    expectTypeOf(extra).toEqualTypeOf<RequestContext | undefined>()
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
  const store = defineStore()({ pathname: '/', pattern: '/' })
  const pathname = store.dispatch((_dispatch, getState) => getState().waypoint.pathname)

  expectTypeOf<LoaderArgs<{}>['store']>().toEqualTypeOf<typeof store>()
  expectTypeOf(store.dispatch((_dispatch, _getState, extra) => extra)).toEqualTypeOf<RequestContext | undefined>()
  expectTypeOf(pathname).toEqualTypeOf<string>()
  // @ts-expect-error Application state requires a configured reducer.
  expectTypeOf(store.getState().visits)
})

test('middleware options distinguish default, customized and disabled thunks', () => {
  const route = { pathname: '/', pattern: '/' }
  const customized = defineStore({
    middleware: (defaults) => defaults({ serializableCheck: false, immutableCheck: { warnAfter: 100 } }),
  })(route)
  const enabled = defineStore({ middleware: (defaults) => defaults({ thunk: true }) })(route)
  const explicit = defineStore({ middleware: (defaults) => defaults({ thunk: { extraArgument: undefined } }) })(route)

  expectTypeOf(customized.dispatch((_dispatch, _getState, extra) => extra)).toEqualTypeOf<RequestContext | undefined>()
  expectTypeOf(enabled.dispatch((_dispatch, _getState, extra) => extra)).toEqualTypeOf<RequestContext | undefined>()
  expectTypeOf(explicit.dispatch((_dispatch, _getState, extra) => extra)).toEqualTypeOf<undefined>()

  const disabled = defineStore({
    reducer: { visits: visits.reducer },
    middleware: (defaults) => defaults({ thunk: false }).concat(readVisits),
  })(route)
  expectTypeOf(disabled.dispatch('readVisits')).toEqualTypeOf<number>()
  // @ts-expect-error The application explicitly removed thunk dispatch.
  disabled.dispatch(() => 1)
})

test('application store factories infer the state accepted during document restoration', () => {
  const factory = defineStore({ reducer: { visits: visits.reducer } })
  const route = { pathname: '/', pattern: '/' }
  const snapshot = factory(route).getState()

  expectTypeOf(factory(route, snapshot).getState().visits).toEqualTypeOf<number>()

  // @ts-expect-error The visits reducer requires a number in the preload.
  factory(route, { ...snapshot, visits: 'one' })
})

test('a middleware callback can read the request context and infers the thunk extra argument it provides', () => {
  const serviceToken = createContextKey<string | null>('serviceToken')
  const createStore = defineStore({
    reducer: { visits: visits.reducer },
    middleware: (getDefaultMiddleware, context) => {
      expectTypeOf(context).toEqualTypeOf<RequestContext | undefined>()

      return getDefaultMiddleware({ thunk: { extraArgument: { serviceToken: context?.get(serviceToken) ?? null } } })
    },
  })
  const store = createStore({ pathname: '/', pattern: '/' })
  const token = store.dispatch((_dispatch, _getState, extra) => extra.serviceToken)

  expectTypeOf(token).toEqualTypeOf<string | null>()
  expectTypeOf(createStore).parameter(2).toEqualTypeOf<RequestContext | undefined>()

  type AppStore = ReturnType<typeof createStore>
  const modules = {
    home: {
      loader: ({ store }: LoaderArgs<{}, AppStore>) => ({
        token: store.dispatch((_dispatch, _getState, extra) => extra.serviceToken),
      }),
      default: () => null,
    },
  }

  createDocumentHandler([], modules, createStore)
})

test('an endpoint can read a typed context key without changing RTK Query’s result types', () => {
  type Book = { id: string; title: string }
  interface Shelf {
    find(id: string): Promise<Book | undefined>
  }

  type ShelfError = { status: 404 } | { status: 'SERVER_ONLY'; error: string }
  const shelf = createContextKey<Shelf>('shelf')

  const booksApi = createReactApi({
    reducerPath: 'booksApi',
    baseQuery: fakeBaseQuery<ShelfError>(),
    endpoints: (build) => ({
      getBook: build.query<Book, string>({
        async queryFn(id, api) {
          const context = requestContext(api)
          expectTypeOf(context).toEqualTypeOf<RequestContext | undefined>()
          expectTypeOf(context).not.toHaveProperty('set')

          const reading = context?.get(shelf)
          expectTypeOf(reading).toEqualTypeOf<Shelf | undefined>()
          if (!reading) return { error: { status: 'SERVER_ONLY', error: `"${api.endpoint}" runs only on the server.` } }

          const book = await reading.find(id)
          return book ? { data: book } : { error: { status: 404 } }
        },
      }),
    }),
  })

  const createStore = defineStore({ apis: [booksApi] })
  type AppStore = ReturnType<typeof createStore>

  const loader = async ({ store }: LoaderArgs<{}, AppStore>) => ({
    book: await store.dispatch(booksApi.endpoints.getBook.initiate('alpha')).unwrap(),
  })
  expectTypeOf<Awaited<ReturnType<typeof loader>>['book']>().toEqualTypeOf<Book>()

  const store = createStore({ pathname: '/', pattern: '/' })
  const state = store.getState()
  expectTypeOf(store.dispatch((_dispatch, _getState, extra) => extra)).toEqualTypeOf<RequestContext | undefined>()
  expectTypeOf<keyof typeof state>().toEqualTypeOf<'booksApi' | 'waypoint'>()
  expectTypeOf(booksApi.endpoints.getBook.select('alpha')(state).data).toEqualTypeOf<Book | undefined>()

  const useBook = () => booksApi.endpoints.getBook.useQueryState('alpha')
  expectTypeOf<ReturnType<typeof useBook>['data']>().toEqualTypeOf<Book | undefined>()
  expectTypeOf<ReturnType<typeof useBook>['error']>().toEqualTypeOf<ShelfError | SerializedError | undefined>()

  // @ts-expect-error The browser selects the entry by the same argument type as the loader.
  booksApi.endpoints.getBook.select(1)
})

const coreApi = createCoreApi({
  reducerPath: 'coreApi',
  baseQuery: fakeBaseQuery(),
  endpoints: (build) => ({
    getOpenTasks: build.query<number, string>({ queryFn: () => ({ data: 3 }) }),
  }),
})

const reactApi = createReactApi({
  reducerPath: 'reactApi',
  baseQuery: fakeBaseQuery(),
  endpoints: (build) => ({
    getTitle: build.query<string, { id: number }>({ queryFn: ({ id }) => ({ data: `Project ${id}` }) }),
  }),
})

test('apis accepts core, React, and injected RTK Query APIs at their reducer paths', () => {
  const injectedApi = coreApi.injectEndpoints({
    endpoints: (build) => ({
      getOwner: build.query<{ name: string }, string>({ queryFn: () => ({ data: { name: 'Ada' } }) }),
    }),
  })

  const createStore = defineStore({
    reducer: { visits: visits.reducer },
    middleware: (defaults) => defaults().concat(readVisits, reactApi.middleware),
    apis: [injectedApi, reactApi],
  })
  const store = createStore({ pathname: '/', pattern: '/' })

  expectTypeOf(store.dispatch((_dispatch, _getState, extra) => extra)).toEqualTypeOf<RequestContext | undefined>()
  const title = store.dispatch(reactApi.endpoints.getTitle.initiate({ id: 1 }))
  expectTypeOf(title.unwrap()).toEqualTypeOf<Promise<string>>()

  const state = store.getState()
  const owner = injectedApi.endpoints.getOwner.select('alpha')(state)
  expectTypeOf(owner.data).toEqualTypeOf<{ name: string } | undefined>()
  expectTypeOf<keyof typeof state>().toEqualTypeOf<'visits' | 'waypoint' | 'coreApi' | 'reactApi'>()
  expectTypeOf(state.coreApi).toEqualTypeOf<ReturnType<typeof injectedApi.reducer>>()
  expectTypeOf(state.reactApi).toEqualTypeOf<ReturnType<typeof reactApi.reducer>>()
  expectTypeOf(state.visits).toEqualTypeOf<number>()
  expectTypeOf(store.dispatch('readVisits')).toEqualTypeOf<number>()
})

test('existing explicit store type arguments describe the reducer map and middleware tuple', () => {
  const reducer = { visits: visits.reducer, coreApi: coreApi.reducer }
  type State = { visits: number; coreApi: ReturnType<typeof coreApi.reducer>; waypoint: RouteState }
  type Middlewares = Tuple<[ThunkMiddleware<State, UnknownAction>, typeof readVisits, typeof coreApi.middleware]>

  const configured = defineStore<typeof reducer, Middlewares>({
    reducer,
    apis: [coreApi],
    middleware: (defaults) => defaults().concat(readVisits, coreApi.middleware),
  })
  const store = configured({ pathname: '/', pattern: '/' })
  expectTypeOf(store.dispatch('readVisits')).toEqualTypeOf<number>()
  expectTypeOf(store.dispatch(coreApi.endpoints.getOpenTasks.initiate('alpha')).unwrap()).toEqualTypeOf<
    Promise<number>
  >()

  const defaults = defineStore<typeof reducer>({ reducer, apis: [coreApi], middleware: (getDefault) => getDefault() })
  expectTypeOf(defaults({ pathname: '/', pattern: '/' }).getState().visits).toEqualTypeOf<number>()
})

test('explicit API reducers must be compatible with the API at that path', () => {
  defineStore({
    // @ts-expect-error The visits counter cannot hold the API's cached state.
    reducer: { coreApi: visits.reducer },
    apis: [coreApi],
  })
})

test('apis accepts only RTK Query APIs', () => {
  defineStore({
    reducer: { visits: visits.reducer },
    // @ts-expect-error A slice has a matching reducer path, but it is not an RTK Query API.
    apis: [visits],
  })
})
