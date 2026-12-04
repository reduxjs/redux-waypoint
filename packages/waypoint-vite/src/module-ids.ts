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

/** Request the server data exports from a managed component. */
const componentDataQuery = 'waypoint-component-data'

/** Append the query that requests a module's client view. */
export function clientViewSpecifier(file: string) {
  return `${file}?${clientViewQuery}`
}

/** Only registered modules can have a Waypoint client view. */
export function isClientView(id: string, splitModules: ReadonlySet<string>) {
  const [file = '', query] = id.split('?')

  return splitModules.has(file) && new URLSearchParams(query).has(clientViewQuery)
}

/** Append the query that requests a managed component's server data. */
export function componentDataSpecifier(file: string) {
  return `${file}?${componentDataQuery}`
}

/** Whether an ID requests a managed component's server data. */
export function isComponentData(id: string) {
  const [, query] = id.split('?')

  return new URLSearchParams(query).has(componentDataQuery)
}
