import type { Platform } from 'waypoint-type-consumer/platform'

import type { Equal, Expect } from '../assert'

export type ReactServerEnvironment = Expect<Equal<Platform, 'react-server'>>
