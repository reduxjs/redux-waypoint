import type { Register } from '@reduxjs/waypoint'

import { defineRoutes, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([route('projects/:projectId', './routes/project.tsx')])

// The Node program sees the same registration as the application.
type Pattern = Register['routes'][number]['pattern']

export const project: Pattern = '/projects/:projectId'

// @ts-expect-error The registered parameter is named projectId.
export const unregistered: Pattern = '/projects/:id'
