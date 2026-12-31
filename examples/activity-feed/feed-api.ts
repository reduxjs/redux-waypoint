import type { Activity, ActivityPage, Author } from './feed.server'

import { createApi } from '@reduxjs/toolkit/query/react'
import { apiRouteQuery } from '@reduxjs/waypoint/query'

/**
 * A page's authors, deduplicated and sorted. The loader and the component both use this argument, so they share one
 * cache entry for each page's authors.
 */
export function authorIdsOf(items: readonly Activity[]) {
  return [...new Set(items.map((item) => item.authorId))].sort()
}

export const feedApi = createApi({
  reducerPath: 'feedApi',
  baseQuery: apiRouteQuery({ baseUrl: '/api' }),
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
      query: (ids) => ({ url: '/authors', params: { ids: ids.join(',') } }),
    }),
  }),
})

export const { useGetActivityInfiniteQuery, useGetAuthorsQuery } = feedApi
