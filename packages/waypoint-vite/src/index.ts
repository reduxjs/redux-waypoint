import type { PluginOption } from 'vite'

import rsc from '@vitejs/plugin-rsc'

import { routeModules } from './route-modules'

export interface WaypointOptions {
  /** Pass the normalized routes from defineRoutes. Module filenames resolve from the Vite root. */
  routes: readonly { readonly file: string }[]
}

/** Split registered route exports before the RSC plugin creates its client references and manifests. */
export function waypoint({ routes }: WaypointOptions): PluginOption[] {
  return [
    {
      name: 'waypoint:react-redux',
      configEnvironment(environment) {
        if (environment === 'rsc' || environment === 'ssr') {
          // Provider and hooks must use the renderer's copy of React, including when Vite's
          // application root differs from the workspace directory that launched the build.
          return { resolve: { noExternal: ['react-redux'] }, optimizeDeps: { exclude: ['react-redux'] } }
        }
      },
    },
    ...routeModules(routes),
    rsc(),
  ]
}
