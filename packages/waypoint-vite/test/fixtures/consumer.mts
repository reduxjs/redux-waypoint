import type { WaypointOptions } from '@reduxjs/waypoint-vite'
import type { PluginOption } from 'vite'

import { defineRoutes, index, route } from '@reduxjs/waypoint'
import { waypoint } from '@reduxjs/waypoint-vite'

export const routes = defineRoutes([index('./page.tsx'), route('detail', './detail.server.tsx')])
const config = { routes } satisfies WaypointOptions
const plugins: PluginOption[] = waypoint(config)
if (!plugins.length) throw new Error('Expected Waypoint build plugins')

// @ts-expect-error Route entries come from a normalized manifest.
void ({ routes: ['project'] } satisfies WaypointOptions)

export default { plugins }
