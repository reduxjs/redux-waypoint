import { fileURLToPath } from 'node:url'
import { normalizePath } from 'vite'

/** The runtime sources ship with the build package so Vite can apply the right React
 * conditions, client-reference transforms, and source maps to each environment.
 */
export function runtimeModulePath(file: string) {
  return normalizePath(fileURLToPath(new URL(`../src/runtime/${file}`, import.meta.url)))
}

const viewQuery = 'waypoint-view'
const dataQuery = 'waypoint-component-data'

export function clientViewSpecifier(file: string) {
  return `${file}?${viewQuery}`
}

export function isClientView(id: string, files: ReadonlySet<string>) {
  const [file = '', query] = id.split('?')

  return files.has(file) && new URLSearchParams(query).has(viewQuery)
}

export function componentDataSpecifier(file: string) {
  return file + '?' + dataQuery
}

export function isComponentData(id: string) {
  return new URLSearchParams(id.split('?')[1]).has(dataQuery)
}
