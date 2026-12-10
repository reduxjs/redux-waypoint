import type { RouteManifest } from '@reduxjs/waypoint'

import type { ComponentFile } from './component-files'
import type { WaypointOptions } from './index'
import type { ResolvedRouteFiles } from './route-modules'

import { resolve } from 'node:path'
import { normalizePath } from 'vite'

import { clientViewSpecifier, componentDataSpecifier, runtimeModulePath } from './module-ids'
import { serverHelperFile } from './route-modules'

export const entries = {
  rsc: 'virtual:waypoint/entry-rsc',
  ssr: 'virtual:waypoint/entry-ssr',
  client: 'virtual:waypoint/entry-browser',
} as const

/** Import the app's store factory, or use `defineStore()` when the app didn't configure one. */
function generateStoreImport(root: string, file: string | undefined) {
  if (file === undefined) return "import { defineStore } from '@reduxjs/waypoint'; const createStore = defineStore()"

  if (typeof file !== 'string' || !file.trim()) {
    throw new Error('Expected a store module filename in the Waypoint configuration.')
  }

  const message = `Waypoint store module "${file}" must default-export a store factory created with defineStore().`

  return [
    `import createStore from ${JSON.stringify(normalizePath(resolve(root, file)))}`,
    `if (typeof createStore !== 'function') throw new TypeError(${JSON.stringify(message)})`,
  ].join('\n')
}

/** Import the app's request middleware, or run none when the app didn't configure a module. */
function generateMiddlewareImport(root: string, file: string | undefined) {
  if (file === undefined) return 'const middleware = [], reportError = undefined'

  if (typeof file !== 'string' || !file.trim()) {
    throw new Error('Expected a middleware module filename in the Waypoint configuration.')
  }

  // Waypoint refuses to load .server modules in the browser, so an accidental client import fails the build.
  if (!serverHelperFile.test(file)) {
    throw new Error(`Waypoint middleware module "${file}" must be a .server module, such as middleware.server.ts.`)
  }

  const message = `Waypoint middleware module "${file}" must export middleware as an array of functions.`

  // Vite's development transform turns a missing named import into undefined. Read the namespace and require the
  // export, so a misnamed export fails in development and in builds instead of running no middleware.
  return [
    `import * as application from ${JSON.stringify(normalizePath(resolve(root, file)))}`,
    'const middleware = application.middleware',
    "const reportError = Reflect.get(application, 'reportError')",
    `if (!Array.isArray(middleware)) throw new TypeError(${JSON.stringify(message)})`,
  ].join('\n')
}

/**
 * Preserve the manifest's route-node identities and bind each distinct module filename once. Only this entry imports
 * the application middleware.
 */
function rscEntry(
  routes: RouteManifest,
  files: ResolvedRouteFiles,
  storeImport: string,
  middlewareImport: string,
  components: ReadonlyMap<string, ComponentFile>,
) {
  const imports: string[] = []
  const moduleEntries: string[] = []
  const viewEntries: string[] = []

  for (const [file, id] of files.byFilename) {
    const routeName = `route${moduleEntries.length}`
    const viewName = `view${moduleEntries.length}`

    imports.push(`import * as ${routeName} from ${JSON.stringify(id)}`)
    moduleEntries.push(`[${JSON.stringify(file)}, ${routeName}]`)

    if (files.clientIds.has(id)) {
      // These are Flight client references. The ordinary route import above owns the
      // callable server selector and loader, even when the route forwards its exports.
      imports.push(`import * as ${viewName} from ${JSON.stringify(clientViewSpecifier(id))}`)
      viewEntries.push(`[${JSON.stringify(file)}, ${viewName}]`)
    }
  }

  const componentEntries: string[] = []

  for (const [id, { file }] of components) {
    const dataName = `data${componentEntries.length}`
    const viewName = `component${componentEntries.length}`

    imports.push(`import * as ${dataName} from ${JSON.stringify(componentDataSpecifier(id))}`)
    imports.push(`import * as ${viewName} from ${JSON.stringify(clientViewSpecifier(id))}`)
    componentEntries.push(`[${JSON.stringify(file)}, { data: ${dataName}, view: ${viewName} }]`)
  }

  return [
    `import { createFlightHandler } from ${JSON.stringify(runtimeModulePath('rsc.tsx'))}`,
    storeImport,
    middlewareImport,
    ...imports,
    `const routes = ${JSON.stringify(routes)}`,
    `const modules = Object.fromEntries([${moduleEntries.join(', ')}])`,
    `const views = new Map([${viewEntries.join(', ')}])`,
    `const render = async (...args) => (await import.meta.viteRsc.loadModule('ssr', 'index')).renderDocument(...args)`,
    `const components = new Map([${componentEntries.join(', ')}])`,
    'export default createFlightHandler(routes, modules, views, createStore, render, components, middleware, reportError)',
  ].join('\n')
}

function ssrEntry(storeImport: string) {
  return [
    `import { createDocumentRenderer } from ${JSON.stringify(runtimeModulePath('ssr.tsx'))}`,
    storeImport,
    'export const renderDocument = createDocumentRenderer(createStore)',
  ].join('\n')
}

function browserEntry(storeImport: string) {
  return [
    `import { hydrateDocument } from ${JSON.stringify(runtimeModulePath('browser.tsx'))}`,
    storeImport,
    'await hydrateDocument(createStore)',
  ].join('\n')
}

/** Generate all entries from the same validated manifest and store import. */
export function generateEntries(
  root: string,
  options: Pick<WaypointOptions, 'store' | 'middleware'>,
  routes: RouteManifest,
  files: ResolvedRouteFiles,
  components: ReadonlyMap<string, ComponentFile>,
) {
  const storeImport = generateStoreImport(root, options.store)
  const middlewareImport = generateMiddlewareImport(root, options.middleware)

  return new Map([
    ['\0' + entries.rsc, rscEntry(routes, files, storeImport, middlewareImport, components)],
    ['\0' + entries.ssr, ssrEntry(storeImport)],
    ['\0' + entries.client, browserEntry(storeImport)],
  ])
}
