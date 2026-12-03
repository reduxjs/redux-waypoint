import { expect, test } from 'vitest'

import { parseRoute } from '../src/route-modules'

/** Evaluate the generated ESM with native lexical scopes and module initialization. */
async function evaluate(code: string) {
  return import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(code)}`)
}

test('computed keys, parameter defaults and shorthand properties retain their module bindings', async () => {
  const route = parseRoute(
    `
    const key = 'name', database = new Map([['id', 'private initializer']]), fallback = 'café 🧭'
    export function loader() { return database.get('id') }
    export default function Page({ [key]: database = fallback }) { return { database } }
    `,
    'project.tsx',
  )

  const view = route.project('view').code

  expect(view).not.toContain('private initializer')
  expect((await evaluate(view)).default({})).toEqual({ database: 'café 🧭' })
  expect((await evaluate(view)).default({ name: 'Project' })).toEqual({ database: 'Project' })

  const data = route.project('data').code
  expect(data).not.toContain('café')
  expect((await evaluate(data)).loader()).toBe('private initializer')
})

test('cyclic declarations and aliased exports work when projected from the same declaration list', async () => {
  const route = parseRoute(
    `
    export const even = n => n === 0 || odd(n - 1), loader = (() => 'private'), odd = n => n !== 0 && even(n - 1)
    export { even as select }
    export default even
    `,
    'project.tsx',
  )
  const view = await evaluate(route.project('view').code)

  expect(view.default).toBe(view.select)
  expect(view.even(6)).toBe(true)
  expect(view.odd(6)).toBe(false)
  expect(view.loader).toBeUndefined()

  const data = await evaluate(route.project('data').code)

  expect(Object.keys(data).sort()).toEqual(['loader', 'select'])
  expect(data.select(1)).toBe(false)
})

test('a loader-only import can contain unused specifiers and a route can import CSS for its effects', () => {
  const route = parseRoute(
    `import './app.css'; import connect, { unused } from './database.server'; const connection = connect(); export const loader = () => connection; export default () => null`,
    'project.tsx',
  )
  const view = route.project('view').code

  expect(view).toContain("import './app.css'")
  expect(view).not.toContain('database.server')
  expect(view).not.toContain('connect')
  expect(route.project('data').code).toContain("import connect from './database.server'")
})

test('diagnoses a client export of the loader through local aliases', () => {
  const route = parseRoute(
    'function implementation() {} const alias = implementation; export const loader = alias; export default implementation',
    'project.tsx',
  )

  expect(() => route.project('view')).toThrow(/client export.*references the server loader/)
})

test('reports the imported name behind a static namespace forwarding expression', () => {
  const route = parseRoute(
    "import * as route from './other'; const run = route['loader']; export { run as loader }",
    'project.tsx',
  )

  expect(route.loaderSource).toBe('./other')
  expect(route.loaderImportName).toBe('loader')
})

test('an initializer cannot change a shared binding as a side effect of constructing loader data', () => {
  const code = `
    let title = 'Original'
    const serverData = (title = 'Changed', { get: () => title })
    export const loader = () => serverData.get()
    export default () => title
  `

  expect(() => parseRoute(code, 'project.tsx')).toThrow(/project.tsx.*top-level mutation/)
})

test('reports opaque loader definitions whose implementation could also be a client export', () => {
  const code = `
    function publicValue() { return 'public' }
    function privateValue() { return 'private' }
    export const select = publicValue
    export const loader = Math.random() > 0.5 ? publicValue : privateValue
  `

  expect(() => parseRoute(code, 'project.tsx')).toThrow(/loader.*function or a static alias/)
})

test('a body var cannot hide a parameter initializer dependency during the split', () => {
  const code = `
    const name = 'outer'
    export function loader() { return name }
    export default function Page(label = name) { var name = 'inner'; return label }
  `

  expect(() => parseRoute(code, 'project.tsx')).toThrow(/parameter initializer "name".*function-body var/)
})

test('route input schemas and their imports stay with the callable server exports', () => {
  const route = parseRoute(
    `
    import { makeSchema } from './validation.server'
    export { search } from './filters.schema'
    export const params = makeSchema()
    export const select = (_, { params }) => ({ id: params.id })
    export default () => null
  `,
    'project.tsx',
  )

  expect(route.viewExports).toEqual(['select', 'default'])
  expect(route.referenceExports).toEqual(['default'])
  expect(route.project('view').code).not.toMatch(/makeSchema|validation.server|filters.schema/)
  expect(route.project('data').code).toContain('makeSchema()')
  expect(route.project('data').code).toContain('./filters.schema')
})
