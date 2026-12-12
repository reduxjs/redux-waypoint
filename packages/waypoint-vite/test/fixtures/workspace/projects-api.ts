import type { BaseQueryFn, FetchBaseQueryError } from '@reduxjs/toolkit/query/react'

import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'
import { requestContext } from '@reduxjs/waypoint'

import { serviceOrigin, serviceToken } from './session'

export type ProjectSummary = { id: string; openTasks: number }

export type ProjectMembers = { id: string; members: string[] }

/** Only the status of a failure reaches Redux state, which Waypoint sends to the browser with the rest of the cache. */
export type ProjectServiceError = { status: number | string }

// The store module imports this one, so describe only the state the base query reads.
type ServiceState = { service: { origin: string } }

const fetchProjectService = fetchBaseQuery({
  prepareHeaders(headers, api) {
    const token = requestContext(api)?.get(serviceToken)
    if (token) headers.set('Authorization', `Bearer ${token}`)
  },
})

function errorStatus(error: FetchBaseQueryError) {
  // A failure whose body isn't JSON is a parsing error with the response status in originalStatus.
  return error.status === 'PARSING_ERROR' ? error.originalStatus : error.status
}

/** Read from the server's configured service origin, or from the one the root loader put in state for the browser. */
const projectServiceQuery: BaseQueryFn<string, unknown, ProjectServiceError> = async (path, api, extraOptions) => {
  const origin = requestContext(api)?.get(serviceOrigin) ?? (api.getState() as ServiceState).service.origin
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
    // Only members can read this endpoint, so the browser has no hook for it. Pages select the server's result.
    getProjectMembers: build.query<ProjectMembers, string>({
      query: (id) => `/projects/${encodeURIComponent(id)}/members`,
    }),
  }),
})

export const { useGetProjectSummaryQuery } = projectsApi
