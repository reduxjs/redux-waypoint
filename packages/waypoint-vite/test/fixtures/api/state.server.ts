import type { RequestMiddleware } from '@reduxjs/waypoint'

import { createContextKey } from '@reduxjs/waypoint'

export const requestNumber = createContextKey<number>('request')
export const visits = { views: 0, pages: 0, components: 0 }
export const initialization: string[] = []
export const guards: RequestMiddleware[] = []
