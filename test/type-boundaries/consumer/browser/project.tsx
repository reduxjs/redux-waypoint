import type { RouteProps } from '@reduxjs/waypoint'

import type * as ProjectModule from '../server/project'

export default function ProjectSummary({ data, loaderData }: RouteProps<typeof ProjectModule>) {
  return (
    <h2 title={data.project.id}>
      {data.heading} {loaderData.revision.toFixed()}
    </h2>
  )
}
