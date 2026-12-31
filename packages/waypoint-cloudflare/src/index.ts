import type { Plugin, ViteBuilder } from 'vite'

import type { WorkerConfig } from '../.artifacts/config/worker'

import { cp, mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

const outputDir = '.cloudflare/output/v1'
const workerDir = 'workers/default'
const handlerImport = '@reduxjs/waypoint-cloudflare/handler'

/** Cloudflare Build Output v1 settings. The adapter supplies the module inventory and runtime defaults. */
export interface CloudflareOptions extends Omit<WorkerConfig, 'manifest' | 'compatibilityDate'> {
  /** Vite-root-relative Worker entry module. Defaults to forwarding every request to Waypoint. */
  entrypoint?: string
  /** Build for `cf previews deploy --prebuilt` instead of a production deployment. */
  preview?: boolean
  /** Vite-root-relative directories keyed by URL segment, e.g. { docs: '../docs/dist' }. */
  staticAssets?: Record<string, string>
  /** Pin the Workers runtime behavior. Defaults to 2026-12-08. */
  compatibilityDate?: string
}

/** Package the finished Waypoint build for the Cloudflare CLI in the app's output directory. */
export function cloudflare(options: CloudflareOptions): Plugin {
  return {
    name: 'waypoint:cloudflare',
    apply: 'build',
    config(config) {
      if (!options.entrypoint) return

      // Compile the Worker separately so its runtime imports and exports never enter the React graphs.
      const outDir = config.build?.outDir ?? 'dist'
      return {
        environments: {
          cloudflare: {
            consumer: 'server',
            resolve: { noExternal: true, conditions: ['workerd', 'worker', 'module', 'browser'] },
            build: {
              ssr: true,
              outDir: join(outDir, outputDir, workerDir, 'bundle'),
              emptyOutDir: false,
              copyPublicDir: false,
              target: 'es2022',
              rolldownOptions: {
                input: resolve(config.root ?? '.', options.entrypoint),
                external: [handlerImport, /^cloudflare:/, /^node:/],
                preserveEntrySignatures: 'strict',
                output: {
                  entryFileNames: 'worker.mjs',
                  // Keep chunks beside the entry so the handler import works from any of them.
                  chunkFileNames: '[name]-[hash].mjs',
                  paths: { [handlerImport]: './server.mjs' },
                },
              },
            },
          },
        },
      }
    },
    generateBundle(_options, bundle) {
      if (this.environment.name !== 'rsc') return

      // Inspect resolved exports so re-exports work without evaluating the Node application during a build.
      for (const entry of Object.values(bundle)) {
        if (entry.type === 'chunk' && entry.isEntry && entry.name === 'index' && entry.exports.includes('startup')) {
          this.error(
            'Cloudflare Workers cannot run Waypoint startup. Remove the startup export and initialize resources on demand in fetch, or use the Node server.',
          )
        }
      }
    },
    buildApp: {
      // Wait for plugin-rsc to finish all three environments, including the final SSR pass.
      order: 'post',
      async handler(builder) {
        await packageWorker(builder, options)
      },
    },
  }
}

// Workers passes bindings and an execution context after the request. Waypoint only needs the request.
const entry = `import handleRequest from './server.mjs'

export default {
  fetch(request) {
    return handleRequest(request)
  },
}
`

/** Write Cloudflare Build Output v1. Preserve Vite's relative imports and lazy chunks. */
async function packageWorker(builder: ViteBuilder, options: CloudflareOptions) {
  const { root, build } = builder.config
  const { entrypoint, preview = false, staticAssets, ...settings } = options
  const dist = resolve(root, build.outDir)
  const output = join(dist, outputDir)
  const worker = join(output, workerDir)
  const bundle = join(worker, 'bundle')
  const assets = join(worker, 'assets')

  await rm(output, { recursive: true, force: true })
  await mkdir(bundle, { recursive: true })

  await cp(join(dist, 'server.mjs'), join(bundle, 'server.mjs'))
  if (entrypoint) {
    await builder.build(builder.environments.cloudflare!)
  } else {
    await writeFile(join(bundle, 'worker.mjs'), entry)
  }

  // The CLI discovers external source maps alongside their JavaScript modules in the private bundle.
  for (const environment of ['rsc', 'ssr']) {
    await cp(join(dist, environment), join(bundle, environment), {
      recursive: true,
      filter: async (path) => (await stat(path)).isDirectory() || /\.m?js(?:\.map)?$/.test(path),
    })
  }

  await cp(join(dist, 'client'), assets, { recursive: true })
  for (const [segment, source] of Object.entries(staticAssets ?? {})) {
    if (!/^[a-zA-Z0-9_-]+$/.test(segment)) {
      throw new Error(`Expected one URL segment for the static asset directory: ${segment}`)
    }
    const destination = join(assets, segment)
    await mkdir(destination)
    await cp(resolve(root, source), destination, { recursive: true })
  }

  const config = {
    ...settings,
    compatibilityDate: settings.compatibilityDate ?? '2026-12-08',
    compatibilityFlags: [...new Set(['nodejs_compat', ...(settings.compatibilityFlags ?? [])])],
    domains: preview ? undefined : settings.domains,
    workersDev: settings.workersDev ?? !settings.domains?.length,
    assets: { htmlHandling: 'auto-trailing-slash', notFoundHandling: 'none', ...settings.assets },
    // Let cf discover the chunk filenames in bundle/ after Vite has hashed them.
    manifest: { type: 'partial', mainModule: 'worker.mjs', modules: {} },
  } satisfies WorkerConfig

  await writeFile(join(worker, 'worker.config.json'), JSON.stringify(config))
  await writeFile(join(output, 'config.json'), JSON.stringify({ buildContext: { isPreview: preview } }))
}
