import type { RouteProps } from '@reduxjs/waypoint'

import type { Equal, Expect } from '../assert'
import type * as ProjectModule from '../server/project'

type Rename = RouteProps<typeof ProjectModule>['actions']['rename']
type Renamed = Extract<Awaited<ReturnType<Rename>>, { status: 'success' }>['data']

export type RenameInput = Expect<Equal<Parameters<Rename>[0], { name: string; pinned?: string | undefined }>>
export type RenameResult = Expect<Equal<Renamed, { id: string; name: string; pinned: boolean; renamedBy: string }>>

export default function ProjectSummary({
  data,
  loaderData,
  params,
  search,
  actions,
}: RouteProps<typeof ProjectModule>) {
  async function pin() {
    const result = await actions.rename({ name: data.heading, pinned: 'true' })
    if (result.status === 'success') document.title = result.data.name
  }

  return (
    <h2
      title={data.project.id}
      data-id={params.projectId}
      data-limit={typeof search.limit === 'string' ? search.limit : '10'}
    >
      {data.heading} {loaderData.revision.toFixed()}
      <button onClick={pin}>Pin</button>
    </h2>
  )
}
