import type { WaypointOptions } from '@reduxjs/waypoint-vite'
import type { ConfigEnv, PluginOption } from 'vite'

import { defineRoutes, index, route } from '@reduxjs/waypoint'
import { waypoint } from '@reduxjs/waypoint-vite'

// Explicit configuration can register the Server Component that discovery treats as a companion. It also adds an RTK
// Query route from outside the routes directory, so discovered mode keeps covering an app with the default store.
const routes = defineRoutes([
  index('./routes/index.tsx'),
  route('detail', './routes/detail.server.tsx'),
  route('summary', './queries/summary.tsx'),
  route('guarded', './routes/guarded.tsx'),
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
        ? waypoint({ routes, store: './packed-store.ts', middleware: './packed-middleware.server.ts' })
        : waypoint(),
  }
}
