import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBuilder, resolveConfig } from 'vite'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { defineRoutes, index } from '../../waypoint/src'
import { waypoint } from '../src'
import { discoverRoutes } from '../src/discovery'

let directory: string
let app: string

beforeEach(async () => {
  directory = await mkdtemp(join(tmpdir(), 'waypoint-containment-'))
  app = join(directory, 'app')
  await mkdir(app)
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

function configure(routesDir: string, publicDir = 'public') {
  return resolveConfig({ root: app, publicDir, configFile: false, plugins: [waypoint({ routesDir })] }, 'build')
}

test('a configured route directory must resolve beneath the application root', async () => {
  const outside = join(directory, 'outside')
  await mkdir(outside)

  const alias = join(app, 'alias')
  expect(discoverRoutes(app, alias)).toEqual([])

  await symlink(outside, alias, 'junction')

  expect(() => discoverRoutes(app, alias)).toThrow(/routesDir.*beneath the Vite root/)
  await expect(configure('alias')).rejects.toThrow(/routesDir.*beneath the Vite root/)
  await expect(configure('alias/missing/pages')).rejects.toThrow(/routesDir.*beneath the Vite root/)

  await symlink(app, join(app, 'self'), 'junction')
  await expect(configure('self')).rejects.toThrow(/routesDir.*beneath the Vite root/)
})

test('discovering through an intermediate link into public assets fails during build configuration', async () => {
  const assets = join(app, 'assets')
  await mkdir(join(assets, 'pages'), { recursive: true })
  await writeFile(join(assets, 'pages/index.tsx'), 'export default function Page() { return null }')

  await symlink(assets, join(app, 'alias'), 'junction')
  await symlink(assets, join(app, 'public'), 'junction')

  await expect(
    createBuilder({
      root: app,
      configFile: false,
      plugins: [waypoint({ routesDir: 'alias/pages' })],
    }),
  ).rejects.toThrow(/overlaps Vite's public directory/)
  await expect(configure('alias/future')).rejects.toThrow(/overlaps Vite's public directory/)
  await expect(configure('assets', 'alias/pages')).rejects.toThrow(/overlaps Vite's public directory/)
})

test.each([true, false])(
  'explicit route files also stay outside public assets with preserveSymlinks=%s',
  async (preserveSymlinks) => {
    const assets = join(app, 'assets')
    await mkdir(assets)
    await writeFile(join(assets, 'page.tsx'), 'export default function Page() { return null }')
    await symlink(assets, join(app, 'public'), 'junction')
    await symlink(assets, join(app, 'alias'), 'junction')
    const routes = defineRoutes([index('./alias/page.tsx')])

    await expect(
      resolveConfig(
        {
          root: app,
          configFile: false,
          plugins: [waypoint({ routes })],
          resolve: { preserveSymlinks },
        },
        'build',
      ),
    ).rejects.toThrow(/inside Vite's public directory/)
  },
)

test('an in-root directory alias supports missing pages and ignores links inside the tree', async () => {
  const content = join(app, 'content')
  await mkdir(content)
  await symlink(content, join(app, 'alias'), 'junction')

  await expect(configure('alias/pages')).resolves.toBeDefined()

  const pages = join(content, 'pages')
  await mkdir(pages)
  await writeFile(join(pages, 'index.tsx'), 'export default function Page() { return null }')
  await symlink(app, join(pages, 'ignored'), 'junction')
  await expect(configure('alias/pages')).resolves.toBeDefined()

  const linkedRoot = join(directory, 'linked-app')
  await symlink(app, linkedRoot, 'junction')

  expect(discoverRoutes(linkedRoot, join(linkedRoot, 'alias/pages'), join(linkedRoot, 'public'))).toEqual(
    defineRoutes([index('./alias/pages/index.tsx')]),
  )
})
