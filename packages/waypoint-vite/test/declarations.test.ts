import type { ApplicationModule } from '../src/application-discovery'

import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

import { discoverApplication } from '../src/application-discovery'
import { generateDeclarations } from '../src/declarations'

test('the compiler and editor fixture uses the declarations produced by discovery', async () => {
  const root = fileURLToPath(new URL('../../../test/type-boundaries/consumer/authoring/', import.meta.url))
  const { modules } = await discoverApplication({
    root,
    publicDir: join(root, 'public'),
    mode: 'development',
    resolve: { alias: [], preserveSymlinks: false },
  })

  const expected = await readFile(join(root, 'waypoint.d.ts'), 'utf8')
  expect(generateDeclarations(root, modules)).toBe(expected)
  expect(generateDeclarations(root, modules.reverse())).toBe(expected)
})

test('normalizes relative paths and escapes module specifiers and non-identifier IDs', () => {
  const root = resolve('app')
  const source = generateDeclarations(root, [
    {
      kind: 'route',
      file: join(root, "ui\\products\\it's here.server.tsx"),
      routeId: 'user\'s "account"\\settings\npage',
      mounts: [],
    },
    { kind: 'route', file: resolve('outside.ts'), routeId: undefined, mounts: [] },
    { kind: 'component', file: join(root, 'ui', 'Product.jsx'), hasInputs: false, reexportsInputs: false },
  ])

  const path = "'./ui/products/it\\'s here.server.tsx'"
  expect(source).toContain(`declare module ${path} {`)
  expect(source).toContain(`type Module = typeof import(${path})`)
  expect(source).toContain(`'user\\'s \\"account\\"\\\\settings\\npage': typeof import(${path})`)
  expect(source).toContain("declare module '../outside.ts'")
  expect(source).toContain("declare module './ui/Product.jsx'")
  expect(source).not.toContain(root)
})

test('adding an unrelated module leaves the other declarations intact', () => {
  const root = resolve('app')
  const route: ApplicationModule = { kind: 'route', file: join(root, 'home.js'), routeId: undefined, mounts: [] }
  const card: ApplicationModule = {
    kind: 'component',
    file: join(root, 'card.tsx'),
    hasInputs: true,
    reexportsInputs: false,
  }

  const before = generateDeclarations(root, [route])
  const after = generateDeclarations(root, [route, card])
  expect(after).not.toContain('NamedRouteModules')
  expect(after).toBe(generateDeclarations(root, [route, { ...card, hasInputs: false }]))
  expect(after).toContain(before.slice(before.indexOf('declare module')))
  expect(generateDeclarations(resolve('another'), [{ ...route, file: resolve('another/home.js') }])).toBe(before)
})
