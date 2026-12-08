import type { RouteProps } from '@reduxjs/waypoint'

import type { Equal, Expect } from '../assert'
import type * as ReportModule from '../server/report'

// The browser sees each record the loader can render, without its response options or its native Responses.
export type ReportData = Expect<
  Equal<RouteProps<typeof ReportModule>['loaderData'], { title: null } | { title: string }>
>
