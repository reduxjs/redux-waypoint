import { cp, mkdir, rm, writeFile } from 'node:fs/promises'

// The Cloudflare CLI reads the v1 Build Output Specification from the deployment directory.
const root = new URL('./dist/.cloudflare/output/v1/', import.meta.url)
const worker = new URL('workers/default/', root)
const bundle = new URL('bundle/worker.mjs', worker)
const assets = new URL('assets/', worker)

await rm(root, { recursive: true, force: true })
await mkdir(new URL('bundle/', worker), { recursive: true })

await cp(new URL('./dist/worker.mjs', import.meta.url), bundle)

// Only the client and Starlight outputs are public. The Worker handles requests with no matching asset.
await cp(new URL('../app/dist/client/', import.meta.url), assets, { recursive: true })
await cp(new URL('../docs/dist/', import.meta.url), new URL('docs/', assets), { recursive: true })

const config = {
  name: 'redux-waypoint',
  compatibilityDate: '2026-12-08',
  compatibilityFlags: ['nodejs_compat'],
  domains: ['waypoint.reduxjs.org'],
  workersDev: false,
  assets: { htmlHandling: 'auto-trailing-slash', notFoundHandling: 'none' },
  manifest: {
    type: 'complete',
    mainModule: 'worker.mjs',
    modules: { 'worker.mjs': { type: 'esm' } },
  },
}

await writeFile(new URL('worker.config.json', worker), JSON.stringify(config))
await writeFile(new URL('config.json', root), JSON.stringify({ buildContext: { isPreview: false } }))
