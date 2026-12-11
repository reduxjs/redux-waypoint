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
  installQueryReducers,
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

/** Installing an API adds one state slice, keyed by its literal reducerPath. */
type ApiReducers<Apis extends readonly QueryApi[]> = {
  [Api in Apis[number] as Api['reducerPath']]: Api['reducer']
}

type RequestState<Reducers, Apis extends readonly QueryApi[]> = StateFromReducersMapObject<Reducers> &
  StateFromReducersMapObject<Omit<ApiReducers<Apis>, keyof Reducers>> & { waypoint: RouteState }
type MiddlewareTuple<State> = Tuple<ReadonlyArray<Middleware<{}, State>>>

/** With no middleware callback RTK installs its default thunk, typed against the full state. */
type InstalledMiddleware<State, Configured> =
  | Configured
  | ([Configured] extends [never] ? Tuple<[ThunkMiddleware<State, UnknownAction>]> : never)

// RTK declares GetDefaultMiddleware without exporting it.
type GetDefaultMiddleware<State> = Parameters<NonNullable<ConfigureStoreOptions<State>['middleware']>>[0]

type StoreOptions<Reducers, Apis extends readonly QueryApi[], Middlewares> = {
  reducer?: Reducers & Partial<ApiReducers<NoInfer<Apis>>>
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
    getDefaultMiddleware: GetDefaultMiddleware<RequestState<Reducers, Apis>>,
    context: RequestContext | undefined,
  ) => InstalledMiddleware<RequestState<Reducers, Apis>, Middlewares>
  /**
   * Install each API's reducer at its reducerPath and append its middleware after the configured middleware. To set
   * an API's middleware order explicitly, include it in the middleware callback. Waypoint delivers the registered
   * APIs' cache entries to the browser.
   *
   * A server request's store saves an error that a query or mutation throws as Waypoint's message, as for a loader's
   * error, so a loader that awaits the query gets that message too. RTK Query logs the original error, and the app's
   * middleware sees it in the rejected action. An awaited mutation result can still contain the original error.
   * Catch what a server implementation throws in its endpoint before returning that result from a loader or action.
   */
  apis?: Apis
}

/**
 * Create a store for this request. SSR and hydration can supply the document snapshot as its initial state. The
 * server passes the request context to the middleware callback.
 */
type RequestStoreFactory<State, Middlewares extends MiddlewareTuple<State>> = (
  route: RouteState,
  snapshot?: State,
  context?: RequestContext,
) => ReturnType<typeof configureStore<State, UnknownAction, InstalledMiddleware<State, Middlewares>>>

// Redux infers state by unwrapping a concrete reducer map. This map is still generic,
// so retain the state-to-reducer relationship it already checked at the call site.
const combineRequestReducers = combineReducers as <State extends Record<string, unknown>>(
  reducers: ReducersMapObject<State>,
) => Reducer<State>

/**
 * Prepare the application's Redux configuration once. Each invocation creates a fresh store.
 * SSR and hydration seed the application reducers from the document's state snapshot.
 * RTK handles middleware and enhancers just as it does for an application-configured store.
 *
 * When a browser action changes an ordinary top-level slice, refreshes and streamed updates keep the browser's
 * value for that entire slice until the next navigation commits. For example, editing a filter in the same slice
 * as a list also protects the list. Keep the filter in a separate UI slice so loaders can refresh the list,
 * or store the list in RTK Query, where Waypoint delivers each cache entry independently.
 */
export function prepareStore<
  Reducers extends AppReducers = {},
  Middlewares extends MiddlewareTuple<RequestState<Reducers, Apis>> = never,
  // Existing callers can specify just Reducers and Middlewares when their reducers already include the APIs.
  const Apis extends readonly QueryApi[] = readonly QueryApi<Extract<keyof Reducers, string>>[],
>(
  storeOptions: StoreOptions<Reducers, Apis, Middlewares> = {},
): RequestStoreFactory<RequestState<Reducers, Apis>, Middlewares> {
  type State = RequestState<Reducers, Apis>
  type Installed = InstalledMiddleware<State, Middlewares>
  const { reducer, middleware } = storeOptions
  const apis = [...(storeOptions.apis ?? [])]

  if (reducer && Object.hasOwn(reducer, 'waypoint')) throw new Error('The "waypoint" reducer key is reserved.')

  const appReducers = installQueryReducers(reducer, apis)

  // Only a store's state shows which reducers belong to RTK Query APIs. Every store uses this reducer map, so
  // checking the first store is enough.
  let checkedApis = false

  return ({ pathname, pattern }, snapshot, context) => {
    // Reuse the snapshot's route state, including its delivery ID, only if it describes this document.
    const savedRoute = snapshot?.waypoint
    const isSameDocument = savedRoute?.pathname === pathname && savedRoute.pattern === pattern
    const initialRoute = isSameDocument ? savedRoute : { pathname, pattern }

    const reducers = { ...appReducers, waypoint: (state = initialRoute) => state }

    // TypeScript can't infer the state type from this generic spread. The reducer map uses the same slice keys
    // as `StateFromReducersMapObject`.
    const reducerMap = reducers as ReducersMapObject<State>

    const store = configureStore<State, UnknownAction, Installed>({
      middleware(getDefaultMiddleware) {
        const configured: MiddlewareTuple<State> = middleware
          ? middleware(getDefaultMiddleware, context)
          : getDefaultMiddleware()
        const missing = apis.map((api) => api.middleware).filter((entry) => !configured.includes(entry))

        // RTK Query middleware adds no dispatch overload. The application's tuple determines dispatch, including
        // any thunk extra argument. concat keeps a tuple supplied by the application reusable across requests.
        const installed: MiddlewareTuple<State> = configured.concat(missing)
        return installed as Installed
      },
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
