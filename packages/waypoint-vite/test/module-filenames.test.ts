import { expect, test } from 'vitest'

import {
  isClientJsx,
  isComponentSource,
  isExplicitRouteFile,
  isSchemaModule,
  isServerHelper,
  isServerModule,
  routeModuleName,
} from '../src/module-filenames'

test('server import checks cover module extensions outside route discovery', () => {
  for (const extension of ['mts', 'cts', 'mjs', 'cjs']) {
    const file = 'editor.server.' + extension
    expect(isServerModule(file)).toBe(true)
    expect(isServerHelper(file)).toBe(true)
    expect(isExplicitRouteFile(file)).toBe(false)
    expect(routeModuleName(file)).toBeUndefined()
    expect(isSchemaModule('editor.schema.' + extension)).toBe(true)
  }

  expect(isExplicitRouteFile('editor.ts')).toBe(true)
  expect(isExplicitRouteFile('editor.server.ts')).toBe(false)
  expect(isExplicitRouteFile('editor.server.tsx')).toBe(true)
  expect(isServerHelper('editor.server.tsx')).toBe(false)
})

test('discovery skips companions while client boundaries follow the final suffix', () => {
  expect(routeModuleName('editor.server.tsx')).toBe('editor')
  expect(isComponentSource('editor.server.tsx')).toBe(false)
  expect(isClientJsx('editor.server.tsx')).toBe(false)
  expect(isClientJsx('editor.schema.tsx')).toBe(false)

  for (const file of ['editor.client.jsx', 'editor.schema.fields.tsx', 'editor.server.preview.tsx']) {
    expect(routeModuleName(file)).toBeUndefined()
    expect(isComponentSource(file)).toBe(false)
    expect(isClientJsx(file)).toBe(true)
  }

  expect(isComponentSource('/cards.server.preview/Editor.tsx')).toBe(true)
})
