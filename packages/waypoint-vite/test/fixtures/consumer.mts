import type { WaypointOptions } from '@reduxjs/waypoint-vite'
import type { PluginOption } from 'vite'

import { waypoint } from '@reduxjs/waypoint-vite'

const config = { routes: [{ file: './project.tsx' }] } satisfies WaypointOptions
const plugins: PluginOption[] = waypoint(config)
if (!plugins.length) throw new Error('Expected Waypoint build plugins')

// @ts-expect-error Route entries come from a normalized manifest and carry their filename.
void ({ routes: ['project'] } satisfies WaypointOptions)
