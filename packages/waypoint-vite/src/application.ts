import type { Plugin } from 'vite'

import type { WaypointOptions } from './index'

import { mkdir, writeFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizePath } from 'vite'

export const entries = {
  rsc: 'virtual:waypoint/entry-rsc',
  ssr: 'virtual:waypoint/entry-ssr',
  client: 'virtual:waypoint/entry-browser',
} as const

/** The runtime sources ship with the build package so Vite can apply the right React
 * conditions, client-reference transforms, and source maps to each environment.
 */
function runtime(name: 'rsc' | 'ssr' | 'browser') {
  const file = fileURLToPath(new URL(`../src/runtime/${name}.tsx`, import.meta.url))
  return JSON.stringify(normalizePath(file))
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
function rscEntry(routes: WaypointOptions['routes'], root: string, store: string) {
  const files = [...new Set(routes.map(({ file }) => file))]
  const imports = files.map(
    (file, i) => `import * as route${i} from ${JSON.stringify(normalizePath(resolve(root, file)))}`,
  )
  const bindings = files.map((file, i) => `[${JSON.stringify(file)}, route${i}]`)
  return [
    `import { createFlightHandler } from ${runtime('rsc')}`,
    store,
    ...imports,
    `const routes = ${JSON.stringify(routes)}`,
    `const modules = Object.fromEntries([${bindings.join(', ')}])`,
    `const render = async (...args) => (await import.meta.viteRsc.loadModule('ssr', 'index')).renderDocument(...args)`,
    'export default createFlightHandler(routes, modules, createStore, render)',
  ].join('\n')
}

export function applicationEntries(options: WaypointOptions): Plugin {
  let root: string
  let output: string
  return {
    name: 'waypoint:application',
    config(config, { command }) {
      const dir = config.build?.outDir ?? 'dist'
      // plugin-rsc loads the other server entry by its .js filename. Vite would
      // otherwise choose .mjs when the application has no type: module manifest.
      const server = (name: 'rsc' | 'ssr') => ({
        build: { outDir: join(dir, name), rolldownOptions: { output: { entryFileNames: '[name].js' } } },
        resolve: { noExternal: true as const },
      })
      return {
        // A deployed document must use React's production encoder and JSX runtime even
        // when started without NODE_ENV. Other server environment variables stay live.
        ...(command === 'build' && {
          define: { 'process.env.NODE_ENV': JSON.stringify('production') },
          oxc: { jsx: { development: false } },
        }),
        environments: {
          rsc: server('rsc'),
          ssr: server('ssr'),
          client: {
            build: { outDir: join(dir, 'client') },
            // A virtual hydration entry can be discovered after the first HTML has streamed.
            // Prebundle its fixed dependencies before Vite can reload that in-flight document.
            optimizeDeps: {
              include: [
                'react',
                'react/jsx-runtime',
                'react/jsx-dev-runtime',
                'react-redux',
                '@reduxjs/waypoint > @reduxjs/toolkit',
              ],
              exclude: ['@reduxjs/waypoint', 'rsc-html-stream'],
            },
          },
        },
      }
    },
    configResolved(config) {
      root = config.root
      output = resolve(root, config.build.outDir)
    },
    resolveId(source) {
      // plugin-rsc's development bootstrap imports the already resolved browser entry.
      for (const entry of Object.values(entries)) {
        if (source === entry || source === '\0' + entry) return '\0' + entry
      }
    },
    load(id) {
      if (id === '\0' + entries.rsc) return rscEntry(options.routes, root, storeImport(root, options.store))
      if (id === '\0' + entries.ssr) {
        return [
          `import { createDocumentRenderer } from ${runtime('ssr')}`,
          storeImport(root, options.store),
          'export const renderDocument = createDocumentRenderer(createStore)',
        ].join('\n')
      }
      if (id === '\0' + entries.client) {
        return [
          `import { hydrateDocument } from ${runtime('browser')}`,
          storeImport(root, options.store),
          'await hydrateDocument(createStore)',
        ].join('\n')
      }
    },
    async writeBundle(result, bundle) {
      if (this.environment.name !== 'rsc') return
      const entry = Object.values(bundle).find((item) => item.type === 'chunk' && item.isEntry && item.name === 'index')
      if (!entry || !result.dir) this.error('Could not locate the built Waypoint request handler.')

      // The standalone server opens this portable Fetch entry. plugin-rsc owns the
      // layout and relative imports of the actual environment bundles underneath it.
      const target = normalizePath(relative(output, join(result.dir, entry.fileName)))
      await mkdir(output, { recursive: true })
      await Promise.all([
        writeFile(join(output, 'server.mjs'), `export { default } from ${JSON.stringify('./' + target)}\n`),
        writeFile(join(output, 'package.json'), '{"type":"module"}\n'),
      ])
    },
  }
}
