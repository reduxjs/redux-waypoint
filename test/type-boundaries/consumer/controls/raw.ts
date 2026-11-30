import type { RouteProps } from '@reduxjs/waypoint'

import type { Equal, Expect } from '../assert'
import type { Wire } from '../server/structural'

type Data = RouteProps<typeof import('../server/raw')>['data']

// The driver's declaration pulls @types/node into this browser program.
export type LeakedBuffer = Expect<Equal<Data['row']['bytes'], Buffer>>
// Mapping after the import changes the visible data shape, after Node globals have already been loaded.
export type LateProjection = Expect<Equal<Wire<Data>['row']['bytes'], Uint8Array>>
process.cwd()
