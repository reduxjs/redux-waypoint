import type { RouteProps } from '@reduxjs/waypoint'

import type { Equal, Expect } from '../assert'

type Props = RouteProps<typeof import('../server/flight-data')>
type Project = { id: string; name: string; createdAt: Date; bytes: Uint8Array<ArrayBuffer> }

export type FlightData = [
  Expect<Equal<Props['loaderData']['project'], Promise<Project>>>,
  Expect<Equal<Props['data']['project'], Project>>,
  Expect<Equal<Props['data']['byId'], Map<string, Project>>>,
  Expect<Equal<Props['data']['tags'], Set<string>>>,
  Expect<Equal<Props['data']['nested']['later'], Promise<Project>>>,
  Expect<Equal<Props['data']['samples'], Uint16Array<ArrayBuffer>>>,
]
