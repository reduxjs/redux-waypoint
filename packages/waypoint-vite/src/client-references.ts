import type { Plugin } from 'vite'

import MagicString from 'magic-string'
import { fileURLToPath } from 'node:url'
import { normalizePath } from 'vite'

import { isClientView } from './route-modules'

/**
 * plugin-rsc 0.5 registers module and asset manifest entries when its RSC transform
 * sees a client directive. Its runtime registerClientReference alone cannot do that.
 * Mark the existing modules after export separation so upstream owns their reference
 * IDs and the SSR and browser graphs still import the same context providers.
 */
export function clientReferences(clientRoutes: ReadonlySet<string>): Plugin {
  const boundaries = new Set<string>()
  const importer = normalizePath(fileURLToPath(new URL('../src/runtime/rsc.tsx', import.meta.url)))

  return {
    name: 'waypoint:client-references',
    applyToEnvironment: (environment) => environment.name === 'rsc',
    perEnvironmentStartEndDuringDev: true,
    async buildStart() {
      boundaries.clear()
      for (const source of ['./presentation', './selection-boundary', '@reduxjs/waypoint/internal/navigation']) {
        const resolved = await this.resolve(source, importer)
        if (!resolved || resolved.external) this.error(`Could not resolve the Waypoint client boundary "${source}".`)
        boundaries.add(resolved.id)
      }
    },
    transform(code, id) {
      if (!boundaries.has(id) && !isClientView(id, clientRoutes)) return

      const output = new MagicString(code).prepend("'use client';\n")
      return { code: output.toString(), map: output.generateMap({ hires: true, source: id }) }
    },
  }
}
