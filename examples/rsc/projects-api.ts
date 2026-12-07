import type { BaseQueryFn, FetchBaseQueryError } from '@reduxjs/toolkit/query/react'

import { createApi, fetchBaseQuery } from '@reduxjs/toolkit/query/react'

export type ProjectSummary = { id: string; openTasks: number }

export type ProjectMembers = { id: string; members: string[] }

/**
 * Waypoint sends query errors to the browser with the rest of the cache, so the example keeps only the status.
 * Upstream bodies and messages never reach Redux state.
 */
export type ProjectServiceError = { status: number | string }

/**
 * The store passes the signed-in user's credential as the thunk extra argument, so it never becomes state. A server
 * store also gets the service origin there, so it can query the service before any loader configures it.
 */
export type ServiceExtra = { serviceToken: string | null; serviceOrigin: string | null }

// The store module imports this one, so describe only the state the base query reads.
type ServiceState = { service: { origin: string } }

const samplePath = /^\/projects\/(?<id>[^/]+)\/(?<field>summary|members)$/

const fetchProjectService = fetchBaseQuery({
  prepareHeaders(headers, { extra }) {
    const token = (extra as ServiceExtra | undefined)?.serviceToken
    if (token) headers.set('Authorization', `Bearer ${token}`)
  },
})

function errorStatus(error: FetchBaseQueryError) {
  // A failure with a body that isn't JSON is a parsing error with the response status in originalStatus.
  return error.status === 'PARSING_ERROR' ? error.originalStatus : error.status
}

function sampleData(path: string) {
  const { id, field } = samplePath.exec(path)?.groups ?? {}
  if (id === undefined) return { error: { status: 404 } }

  const projectId = decodeURIComponent(id)
  if (field === 'members') {
    const members = [`Lead for ${projectId}`, `Reviewer for ${projectId}`]
    return { data: { id: projectId, members } satisfies ProjectMembers }
  }

  return { data: { id: projectId, openTasks: 3 } satisfies ProjectSummary }
}

/** Read from the project service that the server configured. Without one, answer with sample data. */
const projectServiceQuery: BaseQueryFn<string, unknown, ProjectServiceError> = async (path, api, extraOptions) => {
  const origin =
    (api.extra as ServiceExtra | undefined)?.serviceOrigin ?? (api.getState() as ServiceState).service.origin
  if (!origin) return sampleData(path)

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
