import type { InlineConfig, Plugin, ViteDevServer } from 'vite'

import { appendFile, mkdir, mkdtemp, readFile, rm, stat, symlink, unlink, utimes, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer, isRunnableDevEnvironment, normalizePath, resolveConfig } from 'vite'
import { expect, test, vi } from 'vitest'

import { defineRoutes, index, route } from '../../waypoint/src/index'
import { waypoint } from '../src'
import { applicationEntries } from '../src/application'
import * as entries from '../src/application-entries'
import { clientViewSpecifier } from '../src/module-ids'
import { sourceAliases } from './source-aliases'

test('an active client graph keeps its bindings during failed config resolution and in-flight transforms', async () => {
  const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url))
  const app = await mkdtemp(join(fixtures, '.build-state-'))
  const replacement = join(app, 'replacement')
  let server: ViteDevServer | undefined

  try {
    await mkdir(replacement)
    for (const root of [app, replacement]) {
      await writeFile(join(root, 'style.css'), 'h1 { color: navy; }')
      await writeFile(
        join(root, 'page.tsx'),
        `import './style.css'
         function ReadPage() { return { label: 'waypoint-loader-only' } }
         export { ReadPage as loader }
         export default function Page() { return 'Page view' }`,
      )
      await writeFile(
        join(root, 'forwarded.tsx'),
        `export { loader } from './page'
         export default function Forwarded() { return 'Forwarded view' }`,
      )
    }

    // Inline plugins can be reused by Vite when it resolves a replacement configuration.
    const routes = defineRoutes([index('./page.tsx'), route('forwarded', './forwarded.tsx')])
    const plugins = waypoint({ routes })
    const config: InlineConfig = {
      root: app,
      cacheDir: 'node_modules/.vite',
      configFile: false,
      logLevel: 'silent',
      resolve: { alias: sourceAliases },
      plugins,
      server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    }
    const replacementConfig = { ...config, root: replacement }
    const resolveReplacement = vi.fn(() => resolveConfig(replacementConfig, 'serve'))
    const replaceDuringResolve: Plugin = {
      name: 'test-reconfigure-during-route-transform',
      enforce: 'pre',
      async resolveId(source, importer) {
        // Publish a fresh config while Waypoint is resolving the source of this route's forwarded loader.
        if (source === './page' && importer === normalizePath(join(app, 'forwarded.tsx'))) await resolveReplacement()
      },
    }

    server = await createServer({ ...config, plugins: [replaceDuringResolve, plugins] })
    const client = server.environments.client

    const generate = vi.spyOn(entries, 'generateEntries').mockImplementationOnce(() => {
      throw new Error('Entry generation failed')
    })
    try {
      await expect(resolveConfig(replacementConfig, 'serve')).rejects.toThrow('Entry generation failed')
    } finally {
      generate.mockRestore()
    }

    // This view has never been transformed. The failed build must leave its loader separated.
    const view = await client.transformRequest(clientViewSpecifier('/page.tsx'))
    expect(view?.code).toContain('Page view')
    expect(view?.code).not.toContain('waypoint-loader-only')

    const forward = await client.transformRequest(clientViewSpecifier('/forwarded.tsx'))
    expect(resolveReplacement).toHaveBeenCalledOnce()
    expect(forward?.code).toContain('Forwarded view')
    expect(forward?.code).not.toMatch(/\bloader\b/)

    // The CSS belongs to the client view. Its route loader must still return a data record in the old RSC graph.
    const rsc = server.environments.rsc
    if (!rsc || !isRunnableDevEnvironment(rsc)) throw new Error('Expected a runnable RSC environment')
    const page = await rsc.runner.import<{ loader(): unknown }>('/page.tsx')
    expect(page.loader()).toEqual({ label: 'waypoint-loader-only' })
  } finally {
    await server?.close()
    await rm(app, { recursive: true, force: true })
  }
})

test('an existing client graph protects route and component sources when a directory link is retargeted', async () => {
  const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url))
  const app = await mkdtemp(join(fixtures, '.retargeted-directories-'))
  const current = join(app, 'current')
  let server: ViteDevServer | undefined

  try {
    for (const version of ['first', 'next']) {
      await mkdir(join(app, version, 'pages'), { recursive: true })
      await mkdir(join(app, version, 'cards'), { recursive: true })
    }
    await symlink(join(app, 'first'), current, 'junction')
    server = await createServer({
      root: app,
      cacheDir: 'node_modules/.vite',
      configFile: false,
      logLevel: 'silent',
      plugins: [waypoint({ routesDir: 'current/pages', componentsDir: 'current/cards' })],
      server: { middlewareMode: true, watch: null, hmr: false, ws: false },
    })

    const source = "export function loader() { return { label: 'Private' } }; export default () => null"
    await writeFile(join(app, 'next', 'pages', 'report.tsx'), source)
    await writeFile(join(app, 'next', 'cards', 'Badge.tsx'), source)
    await unlink(current)
    await symlink(join(app, 'next'), current, 'junction')

    // Vite resolves imports to physical files. Both now belong to the application awaiting its rescan.
    const client = server.environments.client
    await expect(client.transformRequest('/next/pages/report.tsx')).rejects.toThrow(/register route/)
    await expect(client.transformRequest('/next/cards/Badge.tsx')).rejects.toThrow(/register managed component/)
  } finally {
    await server?.close()
    await rm(app, { recursive: true, force: true })
  }
})

test('overlapping config resolutions keep their own development preflight policy', async () => {
  const plugins = waypoint()
  const root = fileURLToPath(new URL('./fixtures/middleware/', import.meta.url))
  const config: InlineConfig = { root, configFile: false, logLevel: 'silent', plugins }
  const cors = { origin: 'https://example.test' }

  const resolveOther: Plugin = {
    name: 'test-resolve-explicit-cors',
    enforce: 'post',
    async config() {
      const other = await resolveConfig({ ...config, server: { cors } }, 'serve')
      expect(other.server.cors).toMatchObject(cors)
      expect(other.server.cors).not.toHaveProperty('preflightContinue', true)
    },
  }

  const original = await resolveConfig({ ...config, plugins: [plugins, resolveOther] }, 'serve')
  expect(original.server.cors).toHaveProperty('preflightContinue', true)
})

test('development refreshes type-only Inputs without restarting unchanged graphs', async () => {
  const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url))
  const root = await mkdtemp(join(fixtures, '.metadata-'))
  const page = join(root, 'page.server.tsx')
  const card = join(root, 'components/Card.tsx')
  const managed = 'export function select() { return {} }\nexport default () => null'
  const { plugin, stateFor } = applicationEntries({
    routes: defineRoutes([index('./page.server.tsx')]),
  })
  let server: ViteDevServer | undefined

  try {
    await mkdir(join(root, 'components'))
    await writeFile(page, 'export default () => null')
    await writeFile(card, managed)

    server = await createServer({
      root,
      cacheDir: 'node_modules/.vite',
      configFile: false,
      logLevel: 'silent',
      plugins: [plugin],
      server: { middlewareMode: true, hmr: false, ws: false },
    })

    const { config, watcher } = server
    // The initial directory scan can still be in progress when createServer returns.
    await expect.poll(() => Object.values(watcher.getWatched()).flat()).toContain('Card.tsx')

    const modules = () => stateFor(config).modules
    expect(modules()).toMatchObject([{ routeId: undefined }, { hasInputs: false }])

    const output = join(root, 'waypoint.d.ts')
    await utimes(output, 1, 1)

    // Append so the watcher never sees a truncated file that would drop the component binding.
    await appendFile(card, '\nexport interface Inputs { id: string }')
    await expect.poll(modules, { timeout: 5000 }).toMatchObject([{ routeId: undefined }, { hasInputs: true }])
    expect(server.config).toBe(config)
    expect((await stat(output)).mtimeMs).toBe(1000)
  } finally {
    await server?.close()
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
})

test('development updates named lookups when a file-based layout gains, renames and drops its ID', async () => {
  const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url))
  const root = await mkdtemp(join(fixtures, '.route-id-'))
  const layout = join(root, 'routes/layout.server.tsx')
  const source = `
    export function loader() { return { label: 'Found' } }
    export default function Layout({ children }) { return children }
  `
  let server: ViteDevServer | undefined

  try {
    await mkdir(join(root, 'routes'))
    await writeFile(layout, source)
    await writeFile(
      join(root, 'routes/index.server.tsx'),
      `
      export function select(state, { routeData }) {
        function lookup(id) {
          try {
            return routeData(id).loaderData.label
          } catch (error) {
            if (!error.message.includes('No enclosing route has routeId')) throw error
            return 'Missing'
          }
        }

        return { result: lookup('original') + '/' + lookup('renamed') }
      }

      export default function Index({ data }) { return <h1>{data.result}</h1> }
    `,
    )

    server = await createServer({
      root,
      cacheDir: 'node_modules/.vite',
      configFile: false,
      logLevel: 'silent',
      resolve: { alias: sourceAliases },
      plugins: [waypoint()],
      server: { host: '127.0.0.1', port: 0 },
    })
    await server.listen()

    const { watcher } = server
    await expect.poll(() => Object.values(watcher.getWatched()).flat()).toContain('layout.server.tsx')

    for (const [id, expected] of [
      ['original', 'Found/Missing'],
      ['renamed', 'Missing/Found'],
      ['', 'Missing/Missing'],
    ] as const) {
      const previous = server.httpServer
      await writeFile(layout, id ? source + `\nexport const routeId = '${id}'` : source)
      await expect
        .poll(() => server?.httpServer !== previous && server?.httpServer?.listening, { timeout: 12_000 })
        .toBe(true)

      const declarations = await readFile(join(root, 'waypoint.d.ts'), 'utf8')
      if (id) expect(declarations).toContain(`${id}: typeof import('./routes/layout.server.tsx')`)
      else expect(declarations).not.toContain('NamedRouteModules')

      const response = await fetch(server.resolvedUrls!.local[0]!)
      const html = await response.text()
      expect(html).toContain(`<h1>${expected}</h1>`)
    }
  } finally {
    await server?.close()
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
}, 45_000)
