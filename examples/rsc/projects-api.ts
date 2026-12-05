import type { BaseQueryFn, FetchBaseQueryError } from '@reduxjs/toolkit/query/react'

import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'

export type ProjectSummary = { id: string; openTasks: number }

/**
 * Waypoint sends query errors to the browser with the rest of the cache, so the example keeps only the status.
 * Upstream bodies and messages never reach Redux state.
 */
export type ProjectServiceError = { status: number | string }

// The store module imports this one, so describe only the state the base query reads.
type ServiceState = { service: { origin: string } }

const summaryPath = /^\/projects\/(?<id>[^/]+)\/summary$/

const fetchProjectService = fetchBaseQuery()

function errorStatus(error: FetchBaseQueryError) {
  // A failure with a body that isn't JSON is a parsing error with the response status in originalStatus.
  return error.status === 'PARSING_ERROR' ? error.originalStatus : error.status
}

/** Read from the project service that the server configured. Without one, answer with sample data. */
const projectServiceQuery: BaseQueryFn<string, unknown, ProjectServiceError> = async (path, api, extraOptions) => {
  const { origin } = (api.getState() as ServiceState).service

  if (!origin) {
    const id = summaryPath.exec(path)?.groups?.id
    if (id === undefined) return { error: { status: 404 } }

    return { data: { id: decodeURIComponent(id), openTasks: 3 } satisfies ProjectSummary }
  }

  const result = await fetchProjectService(new URL(path, origin).href, api, extraOptions)

  return result.error ? { error: { status: errorStatus(result.error) } } : { data: result.data }
}

export const projectsApi = createApi({
  reducerPath: 'projectsApi',
  baseQuery: projectServiceQuery,
  endpoints: (build) => ({
    getProjectSummary: build.query<ProjectSummary, string>({
      query: (id) => `/projects/${encodeURIComponent(id)}/summary`,
    }),
  }),
})

export const { useGetProjectSummaryQuery } = projectsApi
