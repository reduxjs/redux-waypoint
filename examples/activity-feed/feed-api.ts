import type { BaseQueryFn, FetchArgs, FetchBaseQueryError } from '@reduxjs/toolkit/query/react'

import type { Activity, ActivityPage, Author } from './feed.server'

import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import { createContextKey } from '@reduxjs/waypoint'

/**
 * The origin of the request that the server is answering. On the server, RTK Query needs a full URL to reach the
 * `/api` endpoints, so middleware sets this and the store passes it to the base query. The browser uses relative URLs.
 */
export const apiOrigin = createContextKey<string>('API origin')

export type FeedExtra = { origin: string }

const fetchFromApi = fetchBaseQuery()

/** Request `/api` paths from the server's own origin on the server, and from the page's origin in the browser. */
const apiQuery: BaseQueryFn<string, unknown, FetchBaseQueryError> = (path, api, extraOptions) => {
  const { origin } = api.extra as FeedExtra
  const request: FetchArgs = { url: `${origin}/api${path}` }

  return fetchFromApi(request, api, extraOptions)
}

/**
 * A page's authors, deduplicated and sorted. The loader and the component both use this argument, so they share one
 * cache entry for each page's authors.
 */
export function authorIdsOf(items: readonly Activity[]) {
  return [...new Set(items.map((item) => item.authorId))].sort()
}

export const feedApi = createApi({
  reducerPath: 'feedApi',
  baseQuery: apiQuery,
  tagTypes: ['Activity'],
  endpoints: (build) => ({
    /** An infinite query keeps every loaded page in one cache entry, and fetches the next page on request. */
    getActivity: build.infiniteQuery<ActivityPage, string, number>({
      infiniteQueryOptions: {
        initialPageParam: 0,
        getNextPageParam: (lastPage, _allPages, lastPageParam) => (lastPage.hasMore ? lastPageParam + 1 : undefined),
      },
      query: ({ queryArg, pageParam }) => `/projects/${encodeURIComponent(queryArg)}/activity?page=${pageParam}`,
      providesTags: (_result, _error, projectId) => [{ type: 'Activity', id: projectId }],
    }),
    /** Every author on a page in one request, instead of one request per row. */
    getAuthors: build.query<Author[], string[]>({
      query: (ids) => `/authors?${new URLSearchParams({ ids: ids.join(',') })}`,
    }),
  }),
})

export const { useGetActivityInfiniteQuery, useGetAuthorsQuery } = feedApi
