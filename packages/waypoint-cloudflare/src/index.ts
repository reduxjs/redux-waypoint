import type { Plugin } from 'vite'

import { cp, mkdir, rm, stat, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'

/** Settings for the Worker and any additional static sites mounted alongside the app. */
export interface CloudflareOptions {
  /** Cloudflare Worker service name. */
  name: string
  /** Custom hostnames. Supplying domains disables the workers.dev hostname. */
  domains?: string[]
  /** Build for `cf previews deploy --prebuilt` instead of a production deployment. */
  preview?: boolean
  /** Enable workers.dev preview and version URLs even when production uses a custom domain. */
  previewUrls?: boolean
  /** Workers Logs and Issues settings to include in the prebuilt deployment. */
  observability?: {
    /** Collect invocation and application logs in Cloudflare. */
    enabled?: boolean
    /** Redact query string values in logged request URLs. */
    redactQueryString?: boolean
    /** Group related Worker failures in Cloudflare Issues. */
    issues?: { enabled: boolean }
  }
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
    buildApp: {
      // Wait for plugin-rsc to finish all three environments, including the final SSR pass.
      order: 'post',
      async handler({ config }) {
        await packageWorker(config.root, config.build.outDir, options)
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
async function packageWorker(root: string, outDir: string, options: CloudflareOptions) {
  const dist = resolve(root, outDir)
  const output = join(dist, '.cloudflare/output/v1')
  const worker = join(output, 'workers/default')
  const bundle = join(worker, 'bundle')
  const assets = join(worker, 'assets')

  await rm(output, { recursive: true, force: true })
  await mkdir(bundle, { recursive: true })

  await cp(join(dist, 'server.mjs'), join(bundle, 'server.mjs'))
  await writeFile(join(bundle, 'worker.mjs'), entry)

  // The CLI discovers external source maps alongside their JavaScript modules in the private bundle.
  for (const environment of ['rsc', 'ssr']) {
    await cp(join(dist, environment), join(bundle, environment), {
      recursive: true,
      filter: async (path) => (await stat(path)).isDirectory() || /\.m?js(?:\.map)?$/.test(path),
    })
  }

  await cp(join(dist, 'client'), assets, { recursive: true })
  for (const [segment, source] of Object.entries(options.staticAssets ?? {})) {
    if (!/^[a-zA-Z0-9_-]+$/.test(segment)) {
      throw new Error(`Expected one URL segment for the static asset directory: ${segment}`)
    }
    const destination = join(assets, segment)
    await mkdir(destination)
    await cp(resolve(root, source), destination, { recursive: true })
  }

  const isPreview = options.preview ?? false
  const config = {
    name: options.name,
    compatibilityDate: options.compatibilityDate ?? '2026-12-08',
    compatibilityFlags: ['nodejs_compat'],
    domains: isPreview ? undefined : options.domains,
    workersDev: !options.domains?.length,
    previewUrls: options.previewUrls,
    observability: options.observability,
    assets: { htmlHandling: 'auto-trailing-slash', notFoundHandling: 'none' },
    // Let cf discover the chunk filenames in bundle/ after Vite has hashed them.
    manifest: { type: 'partial', mainModule: 'worker.mjs', modules: {} },
  }

  await writeFile(join(worker, 'worker.config.json'), JSON.stringify(config))
  await writeFile(join(output, 'config.json'), JSON.stringify({ buildContext: { isPreview } }))
}
