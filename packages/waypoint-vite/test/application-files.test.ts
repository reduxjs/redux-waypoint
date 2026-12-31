import type { WaypointOptions } from '../src'

import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer, resolveConfig } from 'vite'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

import { defineRoutes, index } from '../../waypoint/src'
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
  return resolveConfig(
    { root, configFile: false, resolve: { alias: sourceAliases }, plugins: [waypoint(options)] },
    'build',
  )
}

test.each([
  ['store', 'store', 'app.ts'],
  ['server', 'server', 'custom.ts'],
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

test('explicit routing options skip route configuration discovery and remain mutually exclusive', async () => {
  await writeFile(join(root, 'routes.ts'), 'throw new Error("unexpected import")')
  await writeFile(join(root, 'routes.js'), '')
  await expect(configure()).rejects.toThrow(/Ambiguous Waypoint routes.*routes\.ts.*routes\.js/)

  await writeFile(join(root, 'page.tsx'), '')
  const routes = defineRoutes([index('./page.tsx')])
  await expect(configure({ routes })).resolves.toBeDefined()

  await mkdir(join(root, 'pages'))
  await writeFile(join(root, 'pages/index.tsx'), '')
  await expect(configure({ routesDir: 'pages' })).resolves.toBeDefined()
  await writeFile(join(root, 'pages/index.jsx'), '')
  await expect(configure({ routesDir: 'pages' })).rejects.toThrow(/Duplicate index/)

  // @ts-expect-error JavaScript callers can supply both options.
  await expect(configure({ routes, routesDir: 'pages' })).rejects.toThrow(/either routes or routesDir/)
})

test.each([
  ['export default []', /routes\.ts.*named "routes" export/],
  ['export const routes = {}', /routes\.ts.*defineRoutes/],
  ['export const routes = [{ kind: "index", file: "./routes/index.tsx" }]', /routes\.ts.*defineRoutes/],
  ['throw new Error("failed to compose routes")', /routes\.ts.*failed to compose routes/],
  [
    `import { defineRoutes, index } from '@reduxjs/waypoint'
    export const routes = defineRoutes([index('./missing.tsx')])`,
    /routes\.ts.*missing\.tsx/,
  ],
] as const)('rejects an invalid route configuration instead of scanning routes/ for %s', async (source, message) => {
  await mkdir(join(root, 'routes'))
  await writeFile(join(root, 'routes/index.tsx'), '')
  await writeFile(join(root, 'routes.ts'), source)
  await expect(configure()).rejects.toThrow(message)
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

test('development follows the route configuration and its imports as routing switches modes', async () => {
  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  const app = await mkdtemp(join(artifacts, 'route-config-'))
  const root = join(app, 'site')
  await mkdir(join(root, 'routes'), { recursive: true })
  await writeFile(join(root, 'routes/index.tsx'), 'export default function Home() { return <h1>Home</h1> }')
  await writeFile(join(root, 'routes/book.tsx'), 'export default function Book() { return <h1>Book</h1> }')

  const dependency = join(app, 'pages.ts')
  await writeFile(dependency, "export const pages: string[] = ['book']")
  const config = join(root, 'routes.ts')
  const source = `
    import { defineRoutes, index } from '@reduxjs/waypoint'
    import { pages } from '../pages'

    export const routes = defineRoutes(pages.map(name => index('./routes/' + name + '.tsx')))
  `

  const server = await createServer({
    root,
    cacheDir: join(root, 'node_modules/.vite'),
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [waypoint()],
    server: { host: '127.0.0.1', port: 0 },
  })

  try {
    await server.listen()
    const page = (path = '/') =>
      expect.poll(
        async () => {
          const response = await fetch(new URL(path, server.resolvedUrls!.local[0]!), {
            signal: AbortSignal.timeout(3000),
          })
          return [response.status, (await response.text()).match(/<h1>([^<]+)<\/h1>/)?.[1]]
        },
        { timeout: 10_000 },
      )

    const declarations = () => readFile(join(root, 'waypoint.d.ts'), 'utf8')
    await page().toEqual([200, 'Home'])
    await page('/book').toEqual([200, 'Book'])
    const fileRoutes = await declarations()

    await writeFile(config, source)
    await page().toEqual([200, 'Book'])
    await page('/book').toEqual([404, 'Not Found'])

    expect(await declarations()).not.toContain('./routes/index.tsx')
    await writeFile(dependency, "export const pages: string[] = ['index']")
    await page().toEqual([200, 'Home'])
    await page('/book').toEqual([404, 'Not Found'])

    expect(await declarations()).toContain('./routes/index.tsx')
    expect(await declarations()).not.toContain('./routes/book.tsx')

    const book = `
      import { defineRoutes, index } from '@reduxjs/waypoint'
      export const routes = defineRoutes([index('./routes/book.tsx')])
    `
    await writeFile(config, book)
    await page().toEqual([200, 'Book'])

    const configured = await declarations()
    expect(configured).toContain('./routes/book.tsx')
    await writeFile(config, 'export default []')
    await page().toEqual([500, undefined])
    expect(await declarations()).toBe(configured)
    await writeFile(config, book)
    await page().toEqual([200, 'Book'])

    await rm(config)
    await page('/book').toEqual([200, 'Book'])
    expect(await declarations()).toBe(fileRoutes)

    await writeFile(join(root, 'routes.js'), book)
    await page().toEqual([200, 'Book'])
  } finally {
    await server.close()
    await rm(app, { recursive: true, force: true, maxRetries: 3 })
  }
}, 60_000)
