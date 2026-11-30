import type { RouteProps } from '@reduxjs/waypoint'
import type { Platform } from 'waypoint-type-consumer/platform'

import type { Equal, Expect } from '../assert'
import type { ServerPlatform } from '../server/environment'

type Module = typeof import('../server/project')
type Props = RouteProps<Module>
type Projected = RouteProps<typeof import('../server/projected')>['data']
type Row = { id: string; name: string; createdAt: Date; bytes: Uint8Array }

export type BrowserEnvironment = [
  Expect<Equal<Platform, 'browser'>>,
  Expect<Equal<ServerPlatform, 'node'>>,
  Expect<Equal<Props['data']['project'], { id: string; name: string }>>,
  Expect<Equal<Props['loaderData']['project'], Promise<{ id: string; name: string }>>>,
  Expect<Equal<Props['data']['heading'], string>>,
  Expect<Equal<Props['data']['path'], string>>,
  Expect<Equal<Projected['row'], Row>>,
  Expect<Equal<Projected['blob'], Uint8Array>>,
  Expect<Equal<Projected['nested']['later'], Promise<Row>>>,
  Expect<Equal<Projected['published'], Date>>,
  Expect<Equal<Projected['samples'], Uint16Array>>,
]

document.title = 'Waypoint'

// @ts-expect-error The browser compiler has no Node globals.
process.cwd()
// @ts-expect-error The browser compiler has no Node Buffer.
Buffer.alloc(0)
// @ts-expect-error The driver exports declarations only under the Node condition.
export type Driver = typeof import('waypoint-probe-db')
