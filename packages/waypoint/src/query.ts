import type { FetchBaseQueryArgs, FetchBaseQueryFn } from '@reduxjs/toolkit/query'

import { fetchBaseQuery } from '@reduxjs/toolkit/query'

/**
 * Query this application's API routes with RTK Query. The request store runs the matched API route and its
 * middleware directly on the server. The browser fetches the same URL. Use the default thunk extra argument
 * on the server so Waypoint can find the originating request.
 *
 * @example
 * const baseQuery = apiRouteQuery({ baseUrl: '/api' })
 */
export function apiRouteQuery(options: Omit<FetchBaseQueryArgs, 'fetchFn'> = {}): FetchBaseQueryFn {
  return fetchBaseQuery({ ...options, mode: 'same-origin', redirect: 'error' })
}
