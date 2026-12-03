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

import { combineReducers, configureStore } from '@reduxjs/toolkit'

import { withDocumentHydration } from './internal/hydration'

/** The original pathname and the winning destination's composed URL pattern for this document. */
export type RouteState = { pathname: string; pattern: string }

/** State and store shared by every delivery, including applications with additional reducers. */
export type DocumentState = {
  waypoint: RouteState & { delivery?: { id: string; edited: readonly string[] } }
}
export type DocumentStore = Store<DocumentState>

type AppReducers = ReducersMapObject & { waypoint?: never }
type RequestState<Reducers> = StateFromReducersMapObject<Reducers> & { waypoint: RouteState }
type MiddlewareTuple<State> = Tuple<ReadonlyArray<Middleware<{}, State>>>
type DefaultMiddleware<State> = Tuple<[ThunkMiddleware<State, UnknownAction>]>

type StoreOptions<Reducers, Middlewares extends MiddlewareTuple<RequestState<Reducers>>> = Pick<
  ConfigureStoreOptions<RequestState<Reducers>, UnknownAction, Middlewares>,
  'middleware'
> & { reducer?: Reducers }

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
>({ reducer, ...options }: StoreOptions<Reducers, Middlewares> = {}): (
  route: RouteState,
  snapshot?: RequestState<Reducers>,
) => ReturnType<typeof configureStore<RequestState<Reducers>, UnknownAction, Middlewares>> {
  if (reducer && Object.hasOwn(reducer, 'waypoint')) throw new Error('The "waypoint" reducer key is reserved.')

  return ({ pathname, pattern }, snapshot) => {
    const saved = snapshot?.waypoint
    const initialRoute = saved?.pathname === pathname && saved.pattern === pattern ? saved : { pathname, pattern }

    // The spread and StateFromReducersMapObject describe the same slice keys. TypeScript
    // cannot prove that relationship for a generic reducer map.
    const reducers = { ...reducer, waypoint: (state = initialRoute) => state }

    const reducerMap = reducers as ReducersMapObject<RequestState<Reducers>>
    return configureStore<RequestState<Reducers>, UnknownAction, Middlewares>({
      ...options,
      reducer: withDocumentHydration(combineRequestReducers(reducerMap)),
      ...(snapshot && { preloadedState: { ...snapshot, waypoint: initialRoute } }),
    })
  }
}

export const createDefaultStore = prepareStore()

export type DefaultStore = ReturnType<typeof createDefaultStore>
