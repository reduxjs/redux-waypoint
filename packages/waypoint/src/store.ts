import type {
  ConfigureStoreOptions,
  Middleware,
  Reducer,
  ReducersMapObject,
  StateFromReducersMapObject,
  Store,
  ThunkMiddleware,
  Tuple,
  UnknownAction,
} from '@reduxjs/toolkit'

import type { QueryApi } from './internal/query-cache'
import type { RequestContext } from './request-context'

import { applyMiddleware, combineReducers, configureStore } from '@reduxjs/toolkit'

import { withDocumentHydration } from './internal/hydration'
import {
  assertQueryApisDeclared,
  assertQueryApisInstalled,
  maskThrownQueryErrors,
  registerQueryApis,
} from './internal/query-cache'

/** The original pathname and the winning destination's composed URL pattern for this document. */
export type RouteState = { pathname: string; pattern: string }

/** The live browser store tracks local edits until the next navigation, even after a response finishes. */
export type DocumentState = {
  waypoint: RouteState & {
    delivery?: { id: string }
    /** Reducer slices supplied by the server for this page, including streamed updates. */
    serverSlices?: readonly string[]
    localEdits?: readonly string[]
  }
}

export type DocumentStore = Store<DocumentState>

type AppReducers = ReducersMapObject & { waypoint?: never }
type RequestState<Reducers> = StateFromReducersMapObject<Reducers> & { waypoint: RouteState }
type MiddlewareTuple<State> = Tuple<ReadonlyArray<Middleware<{}, State>>>
type DefaultMiddleware<State> = Tuple<[ThunkMiddleware<State, UnknownAction>]>

// RTK declares GetDefaultMiddleware without exporting it.
type GetDefaultMiddleware<State> = Parameters<NonNullable<ConfigureStoreOptions<State>['middleware']>>[0]

type StoreOptions<Reducers, Middlewares extends MiddlewareTuple<RequestState<Reducers>>> = {
  reducer?: Reducers
  /**
   * RTK's middleware callback. A server request store also receives the request context. SSR and browser stores
   * receive undefined. To give RTK Query a server-only value that middleware set, such as a credential or a database
   * client, pass it as the thunk's `extraArgument`. RTK Query passes it to `prepareHeaders` and `queryFn` as `extra`,
   * so loaders and actions can run queries with it. A browser store has none: an endpoint that needs one returns an
   * error there, and the browser reads the entries that loaders delivered with `select` or `useQueryState`. A query
   * hook runs the query again for a failed entry, as RTK does for any entry without data. Never put a credential in
   * state or query arguments: Waypoint sends both to the browser.
   */
  middleware?: (
    getDefaultMiddleware: GetDefaultMiddleware<RequestState<Reducers>>,
    context: RequestContext | undefined,
  ) => Middlewares
  /**
   * RTK Query APIs whose reducer and middleware this store includes, so Waypoint can deliver their cache entries. A
   * server request's store saves an error that a query or mutation throws as Waypoint's message, as for a loader's
   * error, so a loader that awaits the query gets that message too. RTK Query logs the original error, and the app's
   * middleware sees it in the rejected action. A mutation's `initiate()` result still has the original error, which a
   * loader or action that returns the result would send to the browser. Catch what a server implementation throws in
   * its endpoint, and return the failures that the browser should see.
   */
  apis?: readonly QueryApi<NoInfer<Extract<keyof Reducers, string>>>[]
}

/**
 * Create a store for this request. SSR and hydration can supply the document snapshot as its initial state. The
 * server passes the request context to the middleware callback.
 */
type RequestStoreFactory<Reducers, Middlewares extends MiddlewareTuple<RequestState<Reducers>>> = (
  route: RouteState,
  snapshot?: RequestState<Reducers>,
  context?: RequestContext,
) => ReturnType<typeof configureStore<RequestState<Reducers>, UnknownAction, Middlewares>>

// Redux infers state by unwrapping a concrete reducer map. This map is still generic,
// so retain the state-to-reducer relationship it already checked at the call site.
const combineRequestReducers = combineReducers as <State extends Record<string, unknown>>(
  reducers: ReducersMapObject<State>,
) => Reducer<State>

/**
 * Prepare the application's Redux configuration once. Each invocation creates a fresh store.
 * SSR and hydration seed the application reducers from the document's state snapshot.
 * RTK handles middleware and enhancers just as it does for an application-configured store.
 */
export function prepareStore<
  Reducers extends AppReducers = {},
  Middlewares extends MiddlewareTuple<RequestState<Reducers>> = DefaultMiddleware<RequestState<Reducers>>,
>(storeOptions: StoreOptions<Reducers, Middlewares> = {}): RequestStoreFactory<Reducers, Middlewares> {
  const { reducer, middleware, apis = [] } = storeOptions

  if (reducer && Object.hasOwn(reducer, 'waypoint')) throw new Error('The "waypoint" reducer key is reserved.')

  assertQueryApisInstalled(reducer, apis)

  // Only a store's state shows which reducers belong to RTK Query APIs. Every store uses this reducer map, so
  // checking the first store is enough.
  let checkedApis = false

  return ({ pathname, pattern }, snapshot, context) => {
    // Reuse the snapshot's route state, including its delivery ID, only if it describes this document.
    const savedRoute = snapshot?.waypoint
    const isSameDocument = savedRoute?.pathname === pathname && savedRoute.pattern === pattern
    const initialRoute = isSameDocument ? savedRoute : { pathname, pattern }

    const reducers = { ...reducer, waypoint: (state = initialRoute) => state }

    // TypeScript can't infer the state type from this generic spread. The reducer map uses the same slice keys
    // as `StateFromReducersMapObject`.
    const reducerMap = reducers as ReducersMapObject<RequestState<Reducers>>

    const store = configureStore<RequestState<Reducers>, UnknownAction, Middlewares>({
      ...(middleware && { middleware: (getDefaultMiddleware) => middleware(getDefaultMiddleware, context) }),
      // A server request's store sends what it has to the browser. Inside the app's middleware, this enhancer sees
      // every action that reaches the reducer, including those that thunks dispatch, and leaves the store's type alone.
      ...(context && {
        enhancers: (getDefaultEnhancers) => getDefaultEnhancers().concat(applyMiddleware(maskThrownQueryErrors(apis))),
      }),
      reducer: withDocumentHydration(combineRequestReducers(reducerMap)),
      ...(snapshot && { preloadedState: { ...snapshot, waypoint: initialRoute } }),
    })

    if (!checkedApis) {
      assertQueryApisDeclared(store.getState(), apis)
      checkedApis = true
    }
    registerQueryApis(store, apis)

    return store
  }
}

/** Apps without custom Redux configuration get the route reducer and RTK's default middleware. */
export const createDefaultStore = prepareStore()

export type DefaultStore = ReturnType<typeof createDefaultStore>
