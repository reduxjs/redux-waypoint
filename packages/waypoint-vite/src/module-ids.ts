import { fileURLToPath } from 'node:url'
import { normalizePath } from 'vite'

/**
 * The runtime sources ship with the build package so Vite can apply the right React
 * conditions, client-reference transforms, and source maps to each environment.
 */
export function runtimeModulePath(file: string) {
  return normalizePath(fileURLToPath(new URL(`../src/runtime/${file}`, import.meta.url)))
}

/** Request the client exports from a split route or managed component. */
const clientViewQuery = 'waypoint-view'

/** Request an API ancestor's middleware without its page. */
const middlewareQuery = 'waypoint-middleware'

export function middlewareSpecifier(file: string) {
  return `${file}?${middlewareQuery}`
}

/** Request the server data exports from a managed component. */
const componentDataQuery = 'waypoint-component-data'

export function clientViewSpecifier(file: string) {
  return `${file}?${clientViewQuery}`
}

export function componentDataSpecifier(file: string) {
  return `${file}?${componentDataQuery}`
}

/** Vite recognizes asset flags by their literal spelling in the module ID. */
const assetQuery = /[?&](?:raw|url|inline|worker|sharedworker)(?:[=&]|$)/

/**
 * A resolved module ID can be a filesystem path or a virtual ID. Keep its spelling for graph lookups.
 * Waypoint parts are search parameters. Asset flags follow Vite's matching on the original query string.
 */
export function parseModuleId(id: string) {
  const separator = id.indexOf('?')
  const file = separator < 0 ? id : id.slice(0, separator)
  const query = id.slice(file.length)
  const params = query ? new URLSearchParams(query) : undefined

  return {
    file,
    isClientView: params?.has(clientViewQuery) ?? false,
    isMiddleware: params?.has(middlewareQuery) ?? false,
    isComponentData: params?.has(componentDataQuery) ?? false,
    isAsset: assetQuery.test(query),
  }
}
