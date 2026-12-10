import type { WaypointOptions } from '@reduxjs/waypoint-vite'
import type { ConfigEnv, PluginOption } from 'vite'

import { defineRoutes, index, route } from '@reduxjs/waypoint'
import { waypoint } from '@reduxjs/waypoint-vite'

// Explicit configuration adds an RTK Query route from outside the routes directory. Both modes serve the
// Server Component and ordinary client route from the same app directories.
const routes = defineRoutes([
  index('./ui/routes/index.tsx'),
  route('detail', './ui/routes/detail.server.tsx'),
  route('summary', './queries/summary.tsx'),
  route('guarded', './ui/routes/guarded.tsx'),
])

// @ts-expect-error Choose one route source.
void ({ routes: [], routesDir: './pages' } satisfies WaypointOptions)

// @ts-expect-error Route entries come from a normalized manifest.
void ({ routes: ['project'] } satisfies WaypointOptions)

// @ts-expect-error Application middleware comes from a module filename.
void ({ middleware: [] } satisfies WaypointOptions)

export default function config({ mode }: ConfigEnv): { plugins: PluginOption[] } {
  return {
    plugins:
      mode === 'explicit'
        ? waypoint({ routes, componentsDir: 'ui/components' })
        : waypoint({ routesDir: 'ui/routes', componentsDir: 'ui/components' }),
  }
}
