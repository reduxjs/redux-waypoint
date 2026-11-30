import type {
  ConfigureStoreOptions,
  Middleware,
  ReducersMapObject,
  StateFromReducersMapObject,
  ThunkMiddleware,
  Tuple,
  UnknownAction,
} from '@reduxjs/toolkit'

import { configureStore } from '@reduxjs/toolkit'

/** The original pathname and the winning destination's composed URL pattern for this document. */
export type RouteState = { pathname: string; pattern: string }

type AppReducers = ReducersMapObject & { waypoint?: never }
type RequestState<Reducers> = StateFromReducersMapObject<Reducers> & { waypoint: RouteState }
type MiddlewareTuple<State> = Tuple<ReadonlyArray<Middleware<{}, State>>>
type DefaultMiddleware<State> = Tuple<[ThunkMiddleware<State, UnknownAction>]>

type StoreOptions<Reducers, Middlewares extends MiddlewareTuple<RequestState<Reducers>>> = Pick<
  ConfigureStoreOptions<RequestState<Reducers>, UnknownAction, Middlewares>,
  'middleware'
> & { reducer?: Reducers }

/**
 * Prepare the application's Redux configuration once. Each invocation of the returned factory
 * creates a fresh store whose framework reducer starts with the document's matched route.
 * RTK handles middleware and enhancers just as it does for an application-configured store.
 */
export function prepareStore<
  Reducers extends AppReducers = {},
  Middlewares extends MiddlewareTuple<RequestState<Reducers>> = DefaultMiddleware<RequestState<Reducers>>,
>({ reducer, ...options }: StoreOptions<Reducers, Middlewares> = {}): (
  route: RouteState,
) => ReturnType<typeof configureStore<RequestState<Reducers>, UnknownAction, Middlewares>> {
  if (reducer && Object.hasOwn(reducer, 'waypoint')) throw new Error('The "waypoint" reducer key is reserved.')

  return ({ pathname, pattern }) => {
    const initialRoute: RouteState = { pathname, pattern }

    // The spread and StateFromReducersMapObject describe the same slice keys. TypeScript
    // cannot prove that relationship for a generic reducer map.
    const reducers = { ...reducer, waypoint: (state = initialRoute) => state }

    return configureStore<RequestState<Reducers>, UnknownAction, Middlewares>({
      ...options,
      reducer: reducers as ReducersMapObject<RequestState<Reducers>>,
    })
  }
}

export const createDefaultStore = prepareStore()

export type DefaultStore = ReturnType<typeof createDefaultStore>
