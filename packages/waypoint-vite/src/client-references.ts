import type { Environment, Plugin, ResolvedConfig, Rolldown } from 'vite'

import type { ReadBuildModules } from './build-state'

import MagicString from 'magic-string'
import { isAbsolute } from 'node:path'

import { isClientJsx } from './module-filenames'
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
  'get-form',
  'resettable-fields',
  'submission',
  'use-action',
  'use-navigate',
  'use-navigation',
  'navigation-context',
  'route-location-context',
  'route-data',
] as const

const runtimeDirectory = runtimeModulePath('')

/** Apply the app's JSX convention only to source modules. Split facades and the framework own their boundaries. */
function isApplicationJsx(id: string, config: ResolvedConfig, splitModules: ReadonlySet<string>) {
  if (!isClientJsx(id) || !isAbsolute(id) || /[?#\0]/.test(id) || splitModules.has(id)) return false

  return (
    containsPath(config.root, id) &&
    !containsPath(runtimeDirectory, id) &&
    !id.includes('/node_modules/') &&
    !(config.publicDir && containsPath(config.publicDir, id)) &&
    !config.assetsInclude(id)
  )
}

/**
 * In development, Vite can version an installed module's ID with its dependency bundle's hash, which can change while
 * the server runs. Other queries can name different content, so keep them.
 */
function withoutVersion(id: string) {
  return id.replace(/\?v=[\w.-]+$/, '')
}

/**
 * plugin-rsc 0.5 registers module and asset manifest entries when its RSC transform
 * sees a client directive. Its runtime registerClientReference alone cannot do that.
 * Mark client-capable application JSX and existing boundaries after export separation so upstream owns their reference
 * IDs and the SSR and browser graphs still import the same context providers.
 */
export function clientReferences(readModules: ReadBuildModules): Plugin {
  const frameworkBoundaries = new WeakMap<Environment, Promise<ReadonlySet<string>>>()
  const importer = runtimeModulePath('rsc/route-content.tsx')

  /** Resolve the framework boundaries so the transform can recognize them by module ID. */
  async function resolveBoundaries(context: Rolldown.PluginContext): Promise<ReadonlySet<string>> {
    const boundaries = new Set<string>()

    /** A client reference needs a module Vite can resolve and include in the build. */
    const resolveModule = async (source: string, from: string) => {
      const resolved = await context.resolve(source, from)

      if (!resolved || resolved.external) {
        context.error(`Could not resolve the Waypoint module "${source}" from "${from}".`)
      }

      return resolved.id
    }

    for (const source of runtimeBoundaries) {
      boundaries.add(withoutVersion(await resolveModule(source, importer)))
    }

    // The core package's unbundled ESM has the same navigation modules as its source.
    // Both the public APIs and the framework providers reach these exact module IDs.
    const core = await resolveModule('@reduxjs/waypoint', importer)

    for (const name of navigationBoundaries) {
      boundaries.add(withoutVersion(await resolveModule(`./navigation/${name}`, core)))
    }

    return boundaries
  }

  /** Transforms that arrive together share one pass. A failed pass is forgotten, so the next transform tries again. */
  function startResolving(context: Rolldown.PluginContext) {
    const { environment } = context
    const resolving = resolveBoundaries(context)
    frameworkBoundaries.set(environment, resolving)
    resolving.catch(() => frameworkBoundaries.delete(environment))

    return resolving
  }

  return {
    name: 'waypoint:client-references',
    applyToEnvironment: (environment) => environment.name === 'rsc',

    /**
     * Resolve again for each build. In development, wait for the first transform: Vite's dependency scan can be what
     * triggers buildStart, and resolving a package from here would wait for that same scan.
     */
    async buildStart() {
      if (this.environment.mode === 'build') await startResolving(this)
    },

    async transform(code, id) {
      const boundaries = await (frameworkBoundaries.get(this.environment) ?? startResolving(this))
      const { splitModules } = readModules(this.environment.getTopLevelConfig())
      const { file, isClientView } = parseModuleId(id)
      if (
        !boundaries.has(withoutVersion(id)) &&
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
