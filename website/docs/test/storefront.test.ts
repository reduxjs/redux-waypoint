import { strFromU8, unzipSync } from 'fflate'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'

import { checkpoints, storefront } from '../../../examples/storefront/checkpoints/create'
import app from '../../../examples/storefront/package.json'
import { storefrontArchive } from '../src/storefront'

test('the starter download includes only the app, public dependencies and published checkpoints', () => {
  const files = unzipSync(storefrontArchive(storefront))
  const root = 'waypoint-outfitters/'
  const paths = Object.keys(files)
  for (const path of paths) {
    expect(path).toMatch(/^waypoint-outfitters\//)
    expect(path).not.toMatch(/\/(node_modules|dist|\.work|\.artifacts|coverage|test)\/|\.tsbuildinfo$/)
  }

  const manifest = JSON.parse(strFromU8(files[root + 'package.json']!))
  expect(manifest.scripts).toEqual(app.scripts)
  for (const key of ['dependencies', 'devDependencies'] as const) {
    expect(Object.keys(manifest[key])).toEqual(Object.keys(app[key]))
    for (const version of Object.values(manifest[key])) expect(version).toMatch(/^(latest|\^\d+\.\d+\.\d+)$/)
  }

  expect(strFromU8(files[root + 'pnpm-workspace.yaml']!)).toContain('.work/*')
  expect(files[root + 'checkpoints/README.md']).toBeUndefined()
  expect(paths.filter((path) => path.includes('/public/products/'))).toHaveLength(15)
  for (const file of ['routes.ts', 'routes/home.tsx', 'catalog.server.ts', 'storefront.css', 'checkpoints/create.ts']) {
    expect(strFromU8(files[root + file]!)).toBe(readFileSync(join(storefront, file), 'utf8'))
  }
  for (const chapter of checkpoints.slice(1)) {
    expect(paths.some((path) => path.startsWith(root + 'checkpoints/' + chapter.name + '/'))).toBe(true)
  }
})
