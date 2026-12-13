import type { RouteData } from '@reduxjs/waypoint'

import type { Equal, Expect } from '../assert'

import { useRouteData } from '@reduxjs/waypoint'

type Project = typeof import('../server/project')
type Read = ReturnType<typeof useRouteData<Project>>

export type ReadsRouteData = Expect<Equal<Read, RouteData<Project>>>
export type Params = Expect<Equal<Read['params'], Readonly<Record<string, string | undefined>>>>
export type Search = Expect<Equal<Read['search'], Readonly<Record<string, string | readonly string[] | undefined>>>>
export type Selected = Expect<Equal<Read['data']['heading'], string>>
export type Deferred = Expect<Equal<Read['loaderData']['project'], Promise<{ id: string; name: string }>>>

/** A component below the project reads the project’s data by its pattern. A type-only reference names its module. */
export default function ProjectHeading() {
  const { params, search, data, loaderData } = useRouteData<Project>('/projects/:projectId')

  return (
    <p data-id={params.projectId} data-limit={typeof search.limit === 'string' ? search.limit : '10'}>
      {data.heading} {typeof loaderData.project.then}
    </p>
  )
}
