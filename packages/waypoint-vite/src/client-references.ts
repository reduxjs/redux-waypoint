import type { Plugin } from 'vite'

import MagicString from 'magic-string'

import { isClientView, runtimeModulePath } from './module-ids'

/** Runtime client components, resolved from route-content.tsx. */
const runtimeBoundaries = ['./presentation', './selection-boundary', './component-view']

/** Core navigation modules, resolved from the package entry point. */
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
    /** plugin-rsc only turns client directives into references in the rsc environment. */
    applyToEnvironment: (environment) => environment.name === 'rsc',
    perEnvironmentStartEndDuringDev: true,

    /** Resolve the module IDs of the runtime and navigation client boundaries. */
    async buildStart() {
      boundaries.clear()

      /** Resolve a Waypoint module to its ID, failing when it is unresolved or external. */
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

    /** Prepend a 'use client' directive to boundary modules and client views. */
    transform(code, id) {
      if (!boundaries.has(id) && !isClientView(id, splitModules)) return

      const output = new MagicString(code).prepend("'use client';\n")
      return { code: output.toString(), map: output.generateMap({ hires: true, source: id }) }
    },
  }
}
