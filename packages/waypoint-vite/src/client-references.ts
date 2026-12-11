import type { Environment, Plugin, ResolvedConfig } from 'vite'

import type { ReadBuildModules } from './build-state'

import MagicString from 'magic-string'
import { isAbsolute } from 'node:path'

import { parseModuleId, runtimeModulePath } from './module-ids'
import { containsPath } from './route-paths'

/** Resolve these client components relative to the runtime module that imports them. */
const runtimeBoundaries = ['../shared/presentation', '../shared/selection-boundary', '../shared/component-view']

/**
 * Every core navigation module that loads React is a client boundary. Resolve these from the installed Waypoint
 * entry so the providers and hooks use the same contexts.
 */
export const navigationBoundaries = [
  'link',
  'form',
  'resettable-fields',
  'use-navigate',
  'use-navigation',
  'navigation-context',
  'route-location-context',
  'route-data',
] as const

const runtimeDirectory = runtimeModulePath('')

/** Apply the app's JSX convention only to source modules. Split facades and the framework own their boundaries. */
function isApplicationJsx(id: string, config: ResolvedConfig, splitModules: ReadonlySet<string>) {
  if (!/\.[jt]sx$/.test(id) || !isAbsolute(id) || /[?#\0]/.test(id)) return false
  // Routes can forward a params, search, or props schema from a shared .schema companion, including JSX files.
  if (/\.(?:server|schema)\.[jt]sx$/.test(id) || splitModules.has(id)) return false

  return (
    containsPath(config.root, id) &&
    !containsPath(runtimeDirectory, id) &&
    !id.includes('/node_modules/') &&
    !(config.publicDir && containsPath(config.publicDir, id)) &&
    !config.assetsInclude(id)
  )
}

/**
 * plugin-rsc 0.5 registers module and asset manifest entries when its RSC transform
 * sees a client directive. Its runtime registerClientReference alone cannot do that.
 * Mark client-capable application JSX and existing boundaries after export separation so upstream owns their reference
 * IDs and the SSR and browser graphs still import the same context providers.
 */
export function clientReferences(readModules: ReadBuildModules): Plugin {
  const frameworkBoundaries = new WeakMap<Environment, ReadonlySet<string>>()
  const importer = runtimeModulePath('rsc/route-content.tsx')

  return {
    name: 'waypoint:client-references',
    applyToEnvironment: (environment) => environment.name === 'rsc',
    perEnvironmentStartEndDuringDev: true,

    /** Resolve the framework boundaries once so the transform can recognize them by module ID. */
    async buildStart() {
      const boundaries = new Set<string>()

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

      frameworkBoundaries.set(this.environment, boundaries)
    },

    transform(code, id) {
      const { splitModules } = readModules(this.environment.getTopLevelConfig())
      const { file, isClientView } = parseModuleId(id)
      if (
        !frameworkBoundaries.get(this.environment)?.has(id) &&
        !(isClientView && splitModules.has(file)) &&
        !isApplicationJsx(id, this.environment.config, splitModules)
      ) {
        return
      }

      const output = new MagicString(code).prepend("'use client';\n")
      return { code: output.toString(), map: output.generateMap({ hires: true, source: id }) }
    },
  }
}
