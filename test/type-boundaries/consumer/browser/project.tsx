import type { RouteProps } from '@reduxjs/waypoint'

import type * as ProjectModule from '../server/project'

export default function ProjectSummary({ data, loaderData, params, search }: RouteProps<typeof ProjectModule>) {
  return (
    <h2 title={data.project.id} data-id={params.projectId?.toFixed()} data-limit={search.limit.toFixed()}>
      {data.heading} {loaderData.revision.toFixed()}
    </h2>
  )
}
