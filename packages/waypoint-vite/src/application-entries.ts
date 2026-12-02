import type { RouteManifest } from '@reduxjs/waypoint'

import type { ResolvedRouteFiles } from './route-modules'

import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizePath } from 'vite'

import { clientViewSpecifier } from './route-modules'

export const entries = {
  rsc: 'virtual:waypoint/entry-rsc',
  ssr: 'virtual:waypoint/entry-ssr',
  client: 'virtual:waypoint/entry-browser',
} as const

/** The runtime sources ship with the build package so Vite can apply the right React
 * conditions, client-reference transforms, and source maps to each environment.
 */
export function runtimeEntryFile(name: 'rsc' | 'ssr' | 'browser') {
  const file = fileURLToPath(new URL(`../src/runtime/${name}.tsx`, import.meta.url))
  return normalizePath(file)
}

function storeImport(root: string, file: string | undefined) {
  if (file === undefined) return "import { defineStore } from '@reduxjs/waypoint'; const createStore = defineStore()"
  if (typeof file !== 'string' || !file.trim())
    throw new Error('Expected a store module filename in the Waypoint configuration.')

  const message = `Waypoint store module "${file}" must default-export a store factory created with defineStore().`
  return [
    `import createStore from ${JSON.stringify(normalizePath(resolve(root, file)))}`,
    `if (typeof createStore !== 'function') throw new TypeError(${JSON.stringify(message)})`,
  ].join('\n')
}

/** Preserve the manifest's route-node identities and bind each distinct module filename once. */
function rscEntry(routes: RouteManifest, files: ResolvedRouteFiles, store: string) {
  const imports: string[] = []
  const bindings: string[] = []
  const views: string[] = []

  for (const [file, path] of files.byFilename) {
    const i = bindings.length
    imports.push(`import * as route${i} from ${JSON.stringify(path)}`)
    bindings.push(`[${JSON.stringify(file)}, route${i}]`)

    if (files.clientIds.has(path)) {
      // These are Flight client references. The ordinary route import above owns the
      // callable server selector and loader, even when the route forwards its exports.
      imports.push(`import * as view${i} from ${JSON.stringify(clientViewSpecifier(path))}`)
      views.push(`[${JSON.stringify(file)}, view${i}]`)
    }
  }

  return [
    `import { createFlightHandler } from ${JSON.stringify(runtimeEntryFile('rsc'))}`,
    store,
    ...imports,
    `const routes = ${JSON.stringify(routes)}`,
    `const modules = Object.fromEntries([${bindings.join(', ')}])`,
    `const views = new Map([${views.join(', ')}])`,
    `const render = async (...args) => (await import.meta.viteRsc.loadModule('ssr', 'index')).renderDocument(...args)`,
    'export default createFlightHandler(routes, modules, views, createStore, render)',
  ].join('\n')
}

/** Emit the virtual entry belonging to this Vite environment. */
export function applicationEntry(
  id: string,
  root: string,
  store: string | undefined,
  routes: RouteManifest,
  files: ResolvedRouteFiles,
) {
  if (id === '\0' + entries.rsc) return rscEntry(routes, files, storeImport(root, store))
  if (id === '\0' + entries.ssr) {
    return [
      `import { createDocumentRenderer } from ${JSON.stringify(runtimeEntryFile('ssr'))}`,
      storeImport(root, store),
      'export const renderDocument = createDocumentRenderer(createStore)',
    ].join('\n')
  }
  if (id === '\0' + entries.client) {
    return [
      `import { hydrateDocument } from ${JSON.stringify(runtimeEntryFile('browser'))}`,
      storeImport(root, store),
      'await hydrateDocument(createStore)',
    ].join('\n')
  }
}
