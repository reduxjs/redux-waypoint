import type { RouteProps } from '@reduxjs/waypoint'

import type { Expect } from '../assert'

type Data = RouteProps<typeof import('../server/buffer')>['data']

// A bare Buffer in the emitted .d.ts has no declaration in this browser program.
// With skipLibCheck it silently permits assignments to unrelated types.
export type LostBytes = Expect<0 extends 1 & Data['bytes'] ? true : false>

// @ts-expect-error No declaration brought the Node globals into scope.
export type MissingBuffer = typeof Buffer
