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

  expect(route.forwards).toEqual([{ exported: 'loader', source: './other', name: 'loader', nested: false }])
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

test('params and search are ordinary view exports with no role in the data projection', () => {
  const route = parseRoute(
    `
    export const params = { label: 'Params' }
    export const search = () => 'Search'
    export const loader = ({ params, search }) => ({ id: params.id, term: search.q })
    export default () => params.label + search()
  `,
    'project.tsx',
  )

  expect(route.viewExports).toEqual(['params', 'search', 'default'])
  expect(route.referenceExports).toEqual(['params', 'search', 'default'])
  expect(route.project('view').code).toContain('params.label + search()')
  expect(route.project('view').code).not.toContain('loader')
  expect(route.project('data').code).not.toMatch(/'Params'|'Search'/)
})

test('props is an ordinary view export and loader input checks stay on the server', () => {
  const component = parseRoute(
    `
    import { validate } from './validation.server'
    export const props = { className: 'card' }
    export const loader = ({ props }) => ({ id: validate(props.projectId) })
    export const select = (_, { props }) => ({ id: props.projectId })
    export default ({ projectId }) => projectId
  `,
    'components/ProjectSummary.tsx',
  )

  expect(component.viewExports).toEqual(['props', 'select', 'default'])
  expect(component.referenceExports).toEqual(['props', 'default'])
  expect(component.project('view').code).not.toMatch(/validate|validation\.server/)

  const data = component.project('data').code
  expect(data).toContain("import { validate } from './validation.server'")
  expect(data).toContain('export { loader, select }')
})

test.each([
  [
    'aliased namespace and named import',
    "import * as rules from './data.server'; const ns = rules; export const loader = ns['filter']",
    "import { filter as same } from './data.server'; export default () => same",
  ],
  [
    'static namespace read',
    "export { filter as loader } from './data.server'",
    "import * as rules from './data.server'; const ns = rules; export default () => ns.filter",
  ],
  [
    'dynamic namespace read',
    "export { filter as loader } from './data.server'",
    "import * as rules from './data.server'; export default key => rules[key]",
  ],
  [
    'destructured import',
    "export { filter as loader } from './data.server'",
    "import * as rules from './data.server'; export default () => { const { filter: value } = rules; return value }",
  ],
  [
    'exported namespace',
    "export { filter as loader } from './data.server'",
    "import * as rules from './data.server'; export { rules }; export default () => null",
  ],
])('a %s cannot expose a forwarded loader', (_label, loader, view) => {
  const route = parseRoute(loader + ';' + view, 'project.tsx')
  expect(() => route.project('view')).toThrow(/server loader/)
})

test('a namespace can supply a separate utility and a factory can share dependencies with a view', () => {
  const route = parseRoute(
    `
    import * as shared from './other-route'
    const ns = shared, normalize = value => value.trim()
    export const loader = ns.loader
    export const middleware = ns.makeGuards(normalize)
    export default value => { const { format } = ns; return format(normalize(value)) }
  `,
    'project.tsx',
  )

  const view = route.project('view').code
  expect(view).toContain('format(normalize(value))')
  expect(view).toContain('value.trim()')
  expect(view).not.toMatch(/ns\.loader|ns\.makeGuards/)
})

test('an unclaimed initializer cannot read the original binding of a middleware alias', () => {
  const route = parseRoute(
    `
    const original = makeGuards()
    export const middleware = original
    const registered = register(original)
    export default () => null
  `,
    'project.tsx',
  )
  expect(() => route.project('view')).toThrow(/middleware/)
})

test('a computed namespace forward requires a statically known actions export', () => {
  expect(() =>
    parseRoute(
      `
    import * as server from './data.server'
    export const actions = server[pickName()]
    export default () => null
  `,
      'project.tsx',
    ),
  ).toThrow(/cannot identify the actions.*literal name/)
})

test('route middleware and its server imports stay with the data exports', () => {
  const route = parseRoute(
    `
    import './register'
    import './app.css'
    import { readSession } from './session.server'
    const requireViewer = ({ request }) => (readSession(request) ? undefined : new Response(null, { status: 401 }))
    export const middleware = [requireViewer]
    export const select = (_, { params }) => ({ id: params.id })
    export default () => null
  `,
    'project.tsx',
  )

  expect(route.hasMiddleware).toBe(true)
  expect(route.viewExports).toEqual(['select', 'default'])
  expect(route.referenceExports).toEqual(['default'])
  expect(route.project('view').code).not.toMatch(/readSession|requireViewer|session\.server|middleware/)

  const data = route.project('data').code
  expect(data).toContain("import { readSession } from './session.server'")
  expect(data).toContain('export { middleware, select }')

  const layout = route.project('layout-data').code
  expect(layout).toContain("import './register'")
  expect(layout).toContain('export { middleware, select }')
  expect(layout).not.toContain('app.css')
  expect(route.project('view').code).toContain("import './app.css'")
})

test('diagnoses a client export that reads the route middleware', () => {
  const route = parseRoute(
    'const guards = [() => undefined]; export const middleware = guards; export default () => guards.length',
    'project.tsx',
  )

  expect(() => route.project('view')).toThrow(/references the route middleware/)
})

test('records middleware forwarded from a server module', () => {
  const route = parseRoute(
    "export { guards as middleware } from './session.server'; export default () => null",
    'project.tsx',
  )

  expect(route.forwards).toEqual([
    { exported: 'middleware', source: './session.server', name: 'guards', nested: false },
  ])
  expect(route.project('view').code).not.toContain('session.server')
})

test('route actions and their server imports stay with the data exports', () => {
  const route = parseRoute(
    `
    import { action } from '@reduxjs/waypoint'
    import { renameProject } from './projects.server'
    export const actions = { rename: action({ handler: (input) => renameProject(input.name) }) }
    export default ({ actions }) => actions.rename
  `,
    'project.tsx',
  )

  expect(route.hasActions).toBe(true)
  expect(route.viewExports).toEqual(['default'])
  expect(route.project('view').code).not.toMatch(/renameProject|projects\.server|export const actions/)
  expect(route.project('data').code).toContain("import { renameProject } from './projects.server'")
})

test('diagnoses a client export that reads the route actions', () => {
  const route = parseRoute(
    'const declared = {}; export const actions = declared; export default () => Object.keys(declared)',
    'project.tsx',
  )

  expect(() => route.project('view')).toThrow(/references the route actions/)
})

test('records actions forwarded from a server module', () => {
  const route = parseRoute(
    "export { projectActions as actions } from './projects.server'; export default () => null",
    'project.tsx',
  )

  expect(route.forwards).toEqual([
    { exported: 'actions', source: './projects.server', name: 'projectActions', nested: false },
  ])
})

test('a computed namespace forward requires a statically known middleware export', () => {
  expect(() =>
    parseRoute(
      "import * as session from './session.server'; export const middleware = session[pickName()]; export default () => null",
      'project.tsx',
    ),
  ).toThrow(/cannot identify the middleware.*re-export it by name/)
})
