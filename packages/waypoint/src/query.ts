import type { FetchBaseQueryArgs, FetchBaseQueryFn } from '@reduxjs/toolkit/query'

import { fetchBaseQuery } from '@reduxjs/toolkit/query'

type PrepareHeadersArgs = Parameters<NonNullable<FetchBaseQueryArgs['prepareHeaders']>>

/**
 * Query this application's API routes with RTK Query. The request store runs the matched API route and its
 * middleware directly on the server. The browser fetches the same URL. Use the default thunk extra argument
 * on the server so Waypoint can find the originating request.
 *
 * @example
 * const baseQuery = apiRouteQuery({ baseUrl: '/api' })
 */
export function apiRouteQuery(options: Omit<FetchBaseQueryArgs, 'fetchFn'> = {}): FetchBaseQueryFn {
  return (arg, api, extraOptions) => {
    const query = fetchBaseQuery({
      ...options,
      prepareHeaders: (...[headers, info]: PrepareHeadersArgs) => options.prepareHeaders?.(headers, { ...info, arg }),
    })

    // RTK applies endpoint options last, before constructing both the outgoing Request and its metadata.
    const request = typeof arg === 'string' ? { url: arg } : arg
    return query({ ...request, mode: 'same-origin', redirect: 'error' }, api, extraOptions)
  }
}
