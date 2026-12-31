import type { Plugin, ViteBuilder } from 'vite'

import type { WorkerConfig } from '../.artifacts/config/worker'

import { cloudflare as workers } from '@cloudflare/vite-plugin'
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

const startupError =
  'Cloudflare Workers cannot run Waypoint startup. Remove the startup export and initialize resources on demand in fetch, or use the Node server.'

const rscEntry = 'virtual:waypoint/entry-rsc'
const workerEntry = 'virtual:waypoint/cloudflare-worker'

/** Run Waypoint in workerd during development and package the finished application for Workers. */
export function cloudflare(options: CloudflareOptions): Plugin[] {
  // A rename, deletion or transfer can leave a configuration record without a local class.
  const classes = Object.entries(options.exports ?? {}).flatMap(([name, value]) =>
    value.type === 'durable-object' && 'storage' in value ? [name] : [],
  )

  return [...development(options, classes), buildPlugin(options, classes)]
}

function runtime(options: CloudflareOptions) {
  return {
    name: options.name,
    compatibilityDate: options.compatibilityDate ?? '2026-12-08',
    compatibilityFlags: [...new Set(['nodejs_compat', ...(options.compatibilityFlags ?? [])])],
    exports: options.exports,
    env: options.env,
  }
}

/** Cloudflare owns HTTP, WebSockets, HMR and shutdown. Both server graphs run in the same isolate. */
function development(options: CloudflareOptions, classes: string[]): Plugin[] {
  const plugins = workers({
    viteEnvironment: { name: 'rsc', childEnvironments: ['ssr'] },
    config: () => ({ worker: { ...runtime(options), entrypoint: workerEntry } }),
    remoteBindings: false,
    persistState: false,
    inspectorPort: false,
  })

  const apply: Plugin['apply'] = (_, env) => env.command === 'serve' && !env.isPreview
  return [
    ...plugins.map((plugin) => ({ ...plugin, apply })),
    {
      name: 'waypoint:cloudflare-dev',
      enforce: 'pre',
      apply,
      configEnvironment(name) {
        // Prebundle the renderer with React. A mid-render optimizer reload otherwise splits hook state.
        if (name === 'ssr') return { optimizeDeps: { include: ['react-dom/server', 'react-redux'] } }
      },
      applyToEnvironment: (environment) => environment.name === 'rsc',
      resolveId(id) {
        // Resolve custom entries here too. A file entry would start Vite's dependency scan before
        // the handler can load the virtual RSC graph in workerd.
        if (id === workerEntry && options.entrypoint) {
          return this.resolve(resolve(this.environment.config.root, options.entrypoint))
        }

        if (id === workerEntry || id === handlerImport) return '\0' + id
      },
      load(id) {
        if (id === '\0' + workerEntry) return generateWorker(handlerImport, rscEntry, classes)
        if (id !== '\0' + handlerImport) return

        // Throw on dispatch so Vite can finish setting up workerd, accept a fix over HMR and close cleanly.
        return `import * as entry from '${rscEntry}'

export default function handleRequest(request) {
  if ('startup' in entry) throw new Error(${JSON.stringify(startupError)})
  return entry.default(request)
}
`
      },
    },
  ]
}

function buildPlugin(options: CloudflareOptions, classes: string[]): Plugin {
  let classModule: string | undefined

  return {
    name: 'waypoint:cloudflare',
    apply: 'build',
    config(config) {
      const rsc = { build: { rolldownOptions: { external: [/^cloudflare:/] } } }
      if (!options.entrypoint) return { environments: { rsc } }

      // Compile the Worker separately so its runtime imports and exports never enter the React graphs.
      const outDir = config.build?.outDir ?? 'dist'
      return {
        environments: {
          rsc,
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
    // plugin-rsc strips exports during its initial, in-memory scan. Check only the finished entries.
    writeBundle(_options, bundle) {
      const environment = this.environment.name
      if (environment !== 'rsc' && environment !== 'cloudflare') return

      // Use Rolldown's resolved exports so re-exports work without executing application code.
      for (const entry of Object.values(bundle)) {
        if (entry.type !== 'chunk' || !entry.isEntry) continue
        if (environment === 'rsc') {
          if (entry.name !== 'index') continue
          if (entry.exports.includes('startup')) this.error(startupError)
          if (options.entrypoint) continue

          // The portable Node entry exposes only default and startup. Link classes to the same RSC module.
          classModule = './rsc/' + entry.fileName
        }

        for (const name of classes) {
          if (!entry.exports.includes(name) || name === 'default') {
            this.error(
              `Missing Durable Object "${name}". Export it from ${options.entrypoint ?? 'the Waypoint server entry'}.`,
            )
          }
        }
      }
    },
    buildApp: {
      // Wait for plugin-rsc to finish all three environments, including the final SSR pass.
      order: 'post',
      async handler(builder) {
        await packageWorker(builder, options, classModule, classes)
      },
    },
  }
}

/** Only configured classes are Worker exports. Pass just the request and preserve native upgrade responses. */
function generateWorker(handler: string, classModule: string | undefined, classes: string[]) {
  if (classes.length && !classModule) {
    throw new Error('Could not locate the built Waypoint server entry for Durable Objects.')
  }

  const names = classes.map((name) => JSON.stringify(name)).join(', ')
  return `import handleRequest from ${JSON.stringify(handler)}
${names ? `export { ${names} } from ${JSON.stringify(classModule)}` : ''}

export default {
  fetch(request) {
    return handleRequest(request)
  },
}
`
}

/** Write Cloudflare Build Output v1. Preserve Vite's relative imports and lazy chunks. */
async function packageWorker(
  builder: ViteBuilder,
  options: CloudflareOptions,
  classModule: string | undefined,
  classes: string[],
) {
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
    await writeFile(join(bundle, 'worker.mjs'), generateWorker('./server.mjs', classModule, classes))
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
    ...runtime(options),
    domains: preview ? undefined : settings.domains,
    workersDev: settings.workersDev ?? !settings.domains?.length,
    assets: { htmlHandling: 'auto-trailing-slash', notFoundHandling: 'none', ...settings.assets },
    // Let cf discover the chunk filenames in bundle/ after Vite has hashed them.
    manifest: { type: 'partial', mainModule: 'worker.mjs', modules: {} },
  } satisfies WorkerConfig

  await writeFile(join(worker, 'worker.config.json'), JSON.stringify(config))
  await writeFile(join(output, 'config.json'), JSON.stringify({ buildContext: { isPreview: preview } }))
}
