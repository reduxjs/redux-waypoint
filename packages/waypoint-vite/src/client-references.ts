import type { Plugin } from 'vite'

import MagicString from 'magic-string'

import { isClientView, runtimeModulePath } from './module-ids'

/** Resolve these client components relative to the runtime module that imports them. */
const runtimeBoundaries = ['./presentation', './selection-boundary', './component-view']

/**
 * Resolve these navigation modules from the installed Waypoint entry so the providers and hooks use the same
 * contexts.
 */
const navigationBoundaries = ['link', 'use-navigate', 'use-navigation', 'navigation-context', 'route-location-context']

/**
 * plugin-rsc 0.5 registers module and asset manifest entries when its RSC transform
 * sees a client directive. Its runtime registerClientReference alone cannot do that.
 * Mark the existing modules after export separation so upstream owns their reference
 * IDs and the SSR and browser graphs still import the same context providers.
 */
export function clientReferences(splitModules: ReadonlySet<string>): Plugin {
  const boundaries = new Set<string>()
  const importer = runtimeModulePath('route-content.tsx')

  return {
    name: 'waypoint:client-references',
    /** Only the RSC build needs client references. */
    applyToEnvironment: (environment) => environment.name === 'rsc',
    perEnvironmentStartEndDuringDev: true,

    /** Resolve the framework boundaries once so the transform can recognize them by module ID. */
    async buildStart() {
      boundaries.clear()

      /** A client reference needs a module Vite can resolve and include in the build. */
      const resolveModule = async (source: string, from: string) => {
        const resolved = await this.resolve(source, from)

        if (!resolved || resolved.external) {
          this.error(`Could not resolve the Waypoint module "${source}" from "${from}".`)
        }

        return resolved.id
      }

      for (const source of runtimeBoundaries) {
        boundaries.add(await resolveModule(source, importer))
      }

      // The core package's unbundled ESM has the same navigation modules as its source.
      // Both the public APIs and the framework providers reach these exact module IDs.
      const core = await resolveModule('@reduxjs/waypoint', importer)

      for (const name of navigationBoundaries) {
        boundaries.add(await resolveModule(`./navigation/${name}`, core))
      }
    },

    /** Mark the modules plugin-rsc should turn into client references. */
    transform(code, id) {
      if (!boundaries.has(id) && !isClientView(id, splitModules)) return

      const output = new MagicString(code).prepend("'use client';\n")
      return { code: output.toString(), map: output.generateMap({ hires: true, source: id }) }
    },
  }
}
