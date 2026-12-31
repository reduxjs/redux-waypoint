import type { RouteManifest } from '@reduxjs/waypoint'

import type { ComponentFile } from './component-files'
import type { ResolvedRouteFiles } from './route-modules'

import { clientViewSpecifier, componentDataSpecifier, middlewareSpecifier, runtimeModulePath } from './module-ids'

export const entries = {
  rsc: 'virtual:waypoint/entry-rsc',
  client: 'virtual:waypoint/entry-browser',
} as const

// plugin-rsc names each entry above "index". Give SSR its own input name so Cloudflare can
// distinguish the two server source maps by filename, even without their directory paths.
export const ssrInput = { render: 'virtual:waypoint/entry-ssr' } as const

/** Import the app's store factory, or use `defineStore()` when the app didn't configure one. */
function generateStoreImport(file: string | undefined) {
  if (file === undefined) return "import { defineStore } from '@reduxjs/waypoint'; const createStore = defineStore()"

  const message = `Waypoint store module "${file}" must default-export a store factory created with defineStore().`

  return [
    `import createStore from ${JSON.stringify(file)}`,
    `if (typeof createStore !== 'function') throw new TypeError(${JSON.stringify(message)})`,
  ].join('\n')
}

/** Import the app's request middleware, or run none when the app didn't configure a module. */
function generateMiddlewareImport(file: string | undefined) {
  if (file === undefined) return 'const middleware = [], reportError = undefined'

  const message = `Waypoint middleware module "${file}" must export middleware as an array of functions.`

  // Vite's development transform turns a missing named import into undefined. Read the namespace and require the
  // export, so a misnamed export fails in development and in builds instead of running no middleware.
  return [
    `import * as application from ${JSON.stringify(file)}`,
    'const middleware = application.middleware',
    "const reportError = Reflect.get(application, 'reportError')",
    `if (!Array.isArray(middleware)) throw new TypeError(${JSON.stringify(message)})`,
  ].join('\n')
}

const pagesId = 'virtual:waypoint/pages'
const flightHandler = JSON.stringify(runtimeModulePath('rsc/flight-handler.tsx'))

/**
 * Apps with API routes defer the whole page graph until the first page request. Importing one entry keeps all
 * the page imports parallel and lets Vite share modules between API and page requests.
 */
function rscEntry(
  routes: RouteManifest,
  files: ResolvedRouteFiles,
  storeImport: string,
  middlewareImport: string,
  server: string | undefined,
) {
  const imports = [
    "import { createRequestHandler } from '@reduxjs/waypoint/internal/server'",
    `import { pageResponse } from ${flightHandler}`,
    storeImport,
    middlewareImport,
  ]

  // Let the bundler resolve optional exports, including re-exports, without executing application code.
  if (server) {
    imports.push(
      `export * from ${JSON.stringify(server)}`,
      `import * as hooks from ${JSON.stringify(server)}`,
      "const handle = Reflect.get(hooks, 'fetch')",
      "if ('fetch' in hooks && typeof handle !== 'function') {",
      "  throw new TypeError('Export fetch as a function from the server entry.')",
      '}',
    )

    // A page edit must not clear the runner's entire module cache underneath a live startup hook.
    imports.push('if (import.meta.hot) import.meta.hot.accept()')
  }

  const modules: string[] = []
  const ancestors: string[] = []

  for (const [file, id] of files.byFilename) {
    const api = files.apiIds.has(id)
    if (!api && !files.middlewareIds.has(id)) continue

    const specifier = api ? id : middlewareSpecifier(id)
    const name = `route${modules.length + ancestors.length}`
    imports.push(`import * as ${name} from ${JSON.stringify(specifier)}`)
    const table = api ? modules : ancestors
    table.push(`[${JSON.stringify(file)}, ${name}]`)
  }

  const bindings = []
  if (modules.length) {
    // A server layout can forward middleware with export *. Only the resolved namespace tells us if it did.
    imports.push(
      `const ancestors = [${ancestors.join(', ')}].filter(([, route]) => Object.hasOwn(route, 'middleware'))`,
    )
    bindings.push(
      `  api: { modules: Object.fromEntries([${modules.join(', ')}]), ancestors: Object.fromEntries(ancestors) },`,
      `  loadPages: async () => (await import('${pagesId}')).default,`,
    )
  } else {
    imports.push(`import pages from '${pagesId}'`)
    bindings.push('  ...pages,')
  }

  return [
    ...imports,
    `const routes = ${JSON.stringify(routes)}`,
    'const waypoint = createRequestHandler({',
    '  routes, createStore, middleware, reportError, pageResponse,',
    ...bindings,
    '})',
    server
      ? 'export default handle ? async request => handle(request, waypoint) : waypoint'
      : 'export default waypoint',
  ].join('\n')
}

/** Bind each page filename once, including when the manifest mounts it at several URLs. */
function pageEntry(files: ResolvedRouteFiles, components: ReadonlyMap<string, ComponentFile>) {
  const imports: string[] = []
  const moduleEntries: string[] = []
  const viewEntries: string[] = []

  for (const [file, id] of files.byFilename) {
    if (files.apiIds.has(id)) continue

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
    `import { createPages } from ${flightHandler}`,
    ...imports,
    `const modules = Object.fromEntries([${moduleEntries.join(', ')}])`,
    `const views = new Map([${viewEntries.join(', ')}])`,
    `const componentModules = new Map([${componentEntries.join(', ')}])`,
    'async function renderHtml(flight, options) {',
    "  const { renderDocument } = await import.meta.viteRsc.loadModule('ssr', 'render')",
    '  return renderDocument(flight, options)',
    '}',
    'export default createPages({ modules, views, renderHtml, componentModules })',
  ].join('\n')
}

function ssrEntry(storeImport: string) {
  return [
    `import { createDocumentRenderer } from ${JSON.stringify(runtimeModulePath('ssr/document-renderer.tsx'))}`,
    storeImport,
    'export const renderDocument = createDocumentRenderer({ createStore })',
  ].join('\n')
}

function browserEntry(storeImport: string) {
  return [
    `import { hydrateDocument } from ${JSON.stringify(runtimeModulePath('browser/hydrate-document.tsx'))}`,
    storeImport,
    'await hydrateDocument({ createStore })',
  ].join('\n')
}

/** Generate all entries from the same validated manifest and store import. */
export function generateEntries(
  modules: { server: string | undefined; store: string | undefined; middleware: string | undefined },
  routes: RouteManifest,
  files: ResolvedRouteFiles,
  components: ReadonlyMap<string, ComponentFile>,
) {
  const storeImport = generateStoreImport(modules.store)
  const middlewareImport = generateMiddlewareImport(modules.middleware)

  return new Map([
    ['\0' + entries.rsc, rscEntry(routes, files, storeImport, middlewareImport, modules.server)],
    ['\0' + pagesId, pageEntry(files, components)],
    ['\0' + ssrInput.render, ssrEntry(storeImport)],
    ['\0' + entries.client, browserEntry(storeImport)],
  ])
}
