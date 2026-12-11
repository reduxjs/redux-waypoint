const jsxExtension = /\.[jt]sx$/

const companion = /\.(?:client|server|schema)(?:\.|$)/

/** Import protection also covers explicit ESM and CommonJS extensions, beyond the files discovery scans. */
export function isServerModule(file: string) {
  return /\.server\.[cm]?[jt]sx?$/.test(file)
}

/** Middleware must be a server-only helper. JSX files can instead declare Server Components. */
export function isServerHelper(file: string) {
  return isServerModule(file) && !file.endsWith('x')
}

export function isSchemaModule(file: string) {
  return /\.schema\.[cm]?[jt]sx?$/.test(file)
}

/** Application JSX is client-capable by default. Schema companions can share validation with the server. */
export function isClientJsx(file: string) {
  return jsxExtension.test(file) && !isServerModule(file) && !isSchemaModule(file)
}

/** Explicit manifests also support .js and .ts views, except for server-only helpers. */
export function isExplicitRouteFile(file: string) {
  return /\.[jt]sx?$/.test(file) && !/[?#]/.test(file) && !isServerHelper(file)
}

/** Discovery accepts one terminal .server suffix on routes and skips other companion filenames. */
export function routeModuleName(filename: string) {
  if (!jsxExtension.test(filename) || filename.startsWith('.')) return

  const name = filename.replace(jsxExtension, '').replace(/\.server$/, '')
  if (!companion.test(name)) return name
}

/** Managed components skip all companions. Only the filename matters, even when a directory has a marker. */
export function isComponentSource(file: string) {
  const filename = file.slice(file.lastIndexOf('/') + 1)
  return jsxExtension.test(filename) && !companion.test(filename)
}
