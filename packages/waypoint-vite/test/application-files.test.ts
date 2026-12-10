import type { WaypointOptions } from '../src'

import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer, resolveConfig } from 'vite'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { waypoint } from '../src'
import { sourceAliases } from './source-aliases'

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'waypoint-application-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
})

function configure(options: WaypointOptions = {}) {
  return resolveConfig({ root, configFile: false, plugins: [waypoint(options)] }, 'build')
}

test.each([
  ['store', 'store', 'app.ts'],
  ['middleware', 'middleware.server', 'app.server.js'],
] as const)('a %s override chooses one filename even if both defaults exist', async (option, basename, override) => {
  await writeFile(join(root, basename + '.js'), '')
  await writeFile(join(root, basename + '.ts'), '')
  await expect(configure()).rejects.toThrow(
    new RegExp(`Ambiguous Waypoint ${option}.*${basename}\\.ts.*${basename}\\.js`),
  )

  await expect(configure({ [option]: override })).rejects.toThrow(
    new RegExp(option + '.*' + override + '.*existing file'),
  )
  await mkdir(join(root, override))
  await expect(configure({ [option]: override })).rejects.toThrow(/existing file/)
  await rm(join(root, override), { recursive: true })
  await writeFile(join(root, override), '')
  await expect(configure({ [option]: override })).resolves.toBeDefined()
})

test('JS modules supply the same defaults as their TypeScript equivalents', async () => {
  await writeFile(join(root, 'store.js'), '')
  await writeFile(join(root, 'middleware.server.js'), '')
  const options = { root, configFile: false as const, plugins: [waypoint()] }
  const config = await resolveConfig(options, 'serve')
  expect(config.environments.client?.optimizeDeps.entries).toEqual(['store.js'])
  expect(config.server.cors).toMatchObject({ preflightContinue: true })
  const explicitCors = await resolveConfig({ ...options, server: { cors: false } }, 'serve')
  expect(explicitCors.server.cors).toBe(false)
})

test('managed component directories must stay beneath the root and outside public assets', async () => {
  await expect(configure({ componentsDir: root })).rejects.toThrow(/componentsDir.*beneath/)
  await expect(configure({ componentsDir: '../outside' })).rejects.toThrow(/componentsDir.*beneath/)
  await symlink(tmpdir(), join(root, 'escape'), 'junction')
  await expect(configure({ componentsDir: 'escape/future' })).rejects.toThrow(/componentsDir.*beneath/)
  await mkdir(join(root, 'public'))
  await symlink(join(root, 'public'), join(root, 'assets'), 'junction')
  await expect(configure({ componentsDir: 'assets/future' })).rejects.toThrow(/componentsDir.*public directory/)
  await writeFile(join(root, 'cards'), '')
  await expect(configure({ componentsDir: 'cards' })).rejects.toThrow(/componentsDir.*directory/)
  await writeFile(join(root, 'public', 'auth.server.ts'), '')
  await expect(configure({ middleware: 'assets/auth.server.ts' })).rejects.toThrow(/middleware.*public directory/)
})

test('a running server picks up and removes conventional files and recovers from ambiguous ones', async () => {
  // Put the app beneath the package so Vite can resolve the runtime's dependencies.
  const artifacts = new URL('../.artifacts/', import.meta.url)
  await mkdir(artifacts, { recursive: true })
  const app = await mkdtemp(fileURLToPath(new URL('application-modules-', artifacts)))
  await mkdir(join(app, 'routes'))
  await writeFile(
    join(app, 'routes/index.tsx'),
    `
    export function loader({ store }) { return { title: store.getState().title ?? 'Fallback' } }
    export default function Page({ data }) { return <h1>{data.title}</h1> }
  `,
  )
  const configFile = join(app, 'vite.config.mts')
  const pluginConfig = (options: WaypointOptions) =>
    `import { waypoint } from '@reduxjs/waypoint-vite'; export default { plugins: [waypoint(${JSON.stringify(options)})] }`
  await writeFile(configFile, pluginConfig({}))
  const server = await createServer({
    root: app,
    cacheDir: join(app, 'node_modules/.vite'),
    configFile,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    server: { host: '127.0.0.1', port: 0 },
  })
  try {
    await server.listen()
    const page = () =>
      expect.poll(
        async () => {
          const result = await fetch(server.resolvedUrls!.local[0]!, { signal: AbortSignal.timeout(3000) })
          return [(await result.text()).match(/<h1>([^<]+)<\/h1>/)?.[1], result.headers.get('X-App')]
        },
        { timeout: 10000 },
      )
    await page().toEqual(['Fallback', null])
    const store = join(app, 'store.js')
    await writeFile(
      store,
      "import { defineStore } from '@reduxjs/waypoint'; export default defineStore({reducer:{title: () => 'Configured'}})",
    )
    await page().toEqual(['Configured', null])
    expect(server.environments.client.config.optimizeDeps.entries).toContain('store.js')

    const middleware = join(app, 'middleware.server.ts')
    await writeFile(
      middleware,
      "export const middleware = [async (_, next) => { (await next()).headers.set('X-App','yes') }]",
    )
    await page().toEqual(['Configured', 'yes'])
    expect(server.config.server.cors).toMatchObject({ preflightContinue: true })

    const error = vi.spyOn(server.config.logger, 'error')
    await writeFile(
      join(app, 'store.ts'),
      "import { defineStore } from '@reduxjs/waypoint'; export default defineStore({reducer:{title: () => 'Recovered'}})",
    )
    await expect.poll(() => error.mock.calls.flat().join(' '), { timeout: 10000 }).toContain('Ambiguous Waypoint store')
    expect((await fetch(server.resolvedUrls!.local[0]!)).status).toBe(500)
    await rm(store)
    await page().toEqual(['Recovered', 'yes'])
    await rm(middleware)
    await page().toEqual(['Recovered', null])
    expect(server.config.server.cors).not.toMatchObject({ preflightContinue: true })
    await rm(join(app, 'store.ts'))
    await page().toEqual(['Fallback', null])

    // Editing the Vite config changes which files are imported and watched.
    await writeFile(
      join(app, 'state.js'),
      "import { defineStore } from '@reduxjs/waypoint'; export default defineStore({reducer:{title: () => 'Override'}})",
    )
    await writeFile(configFile, pluginConfig({ store: './state.js' }))
    await page().toEqual(['Override', null])
    expect(server.environments.client.config.optimizeDeps.entries).toContain('state.js')

    // An unrelated middleware addition triggers another config resolution. Both conventional stores remain ignored.
    await writeFile(store, '')
    await writeFile(join(app, 'store.ts'), '')
    await writeFile(
      middleware,
      "export const middleware = [async (_, next) => { (await next()).headers.set('X-App','updated') }]",
    )
    await page().toEqual(['Override', 'updated'])
  } finally {
    await server.close()
    await rm(app, { recursive: true, force: true, maxRetries: 3 })
  }
}, 60_000)
