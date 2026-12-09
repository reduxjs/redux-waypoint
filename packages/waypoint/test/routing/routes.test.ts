import { describe, expect, test } from 'vitest'

import { defineRoutes, index, layout, route } from '../../src/index'

describe('defineRoutes', () => {
  test('composes relative paths and preserves the ordered chain of enclosing modules', () => {
    const nodes = defineRoutes([
      layout('./layout.tsx', [
        index('./home.tsx'),
        route('about', './about.tsx'),
        route('projects', './projects.tsx', [
          index('./projects/index.tsx'),
          layout('./project-shell.tsx', [route(':projectId', './project.tsx', [route('files/*', './files.tsx')])]),
        ]),
      ]),
      route('help', './help.tsx'),
    ])

    expect(nodes.map(({ id, parentId, kind, pattern, file }) => [id, parentId, kind, pattern, file])).toEqual([
      [0, null, 'layout', '/', './layout.tsx'],
      [1, 0, 'index', '/', './home.tsx'],
      [2, 0, 'route', '/about', './about.tsx'],
      [3, 0, 'route', '/projects', './projects.tsx'],
      [4, 3, 'index', '/projects', './projects/index.tsx'],
      [5, 3, 'layout', '/projects', './project-shell.tsx'],
      [6, 5, 'route', '/projects/:projectId', './project.tsx'],
      [7, 6, 'route', '/projects/:projectId/files/*', './files.tsx'],
      [8, null, 'route', '/help', './help.tsx'],
    ])
  })

  test('normalizes plain declaration data and assigns IDs by position even for reused modules', () => {
    const home = index('  ./routes/../routes/[index].tsx  ')
    const declarations = [layout('shell.tsx', [home]), route('archive', 'shell.tsx', [home])]
    const nodes = defineRoutes(declarations)

    expect(defineRoutes(declarations)).toEqual(nodes)
    expect(nodes.map(({ id }) => id)).toEqual([0, 1, 2, 3])
    expect(nodes[1]?.file).toBe('  ./routes/../routes/[index].tsx  ')
    expect(
      defineRoutes([{ kind: 'layout', file: 'shell.tsx', children: [{ kind: 'index', file: home.file }] }]),
    ).toEqual(nodes.slice(0, 2))
    expect(defineRoutes([])).toEqual([])
  })

  test('retains pattern spelling and joins children at a single slash', () => {
    const nodes = defineRoutes([route('caf%C3%A9/', 'parent', [index('default'), route('photos/%2F/:id/', 'photos')])])

    expect(nodes.map(({ pattern }) => pattern)).toEqual(['/caf%C3%A9/', '/caf%C3%A9/', '/caf%C3%A9/photos/%2F/:id/'])
  })

  test('allows a layout and an index to inherit a terminal splat', () => {
    const nodes = defineRoutes([route('*', 'files', [layout('shell', [index('default')])])])

    expect(nodes.map(({ pattern }) => pattern)).toEqual(['/*', '/*', '/*'])
  })

  test.each(['', '/', '/absolute', '//host', 'a//b', '..', '%2e', 'bad%', ':bad-name', ':optional?', 'a/*/b'])(
    'rejects invalid route fragment %j',
    (path) => {
      expect(() => defineRoutes([layout('shell', [route(path, 'child')])])).toThrow(/path|segment|splat/i)
    },
  )

  test('validates the full composed pattern below pathless layouts', () => {
    expect(() => defineRoutes([route('files/*', 'files', [layout('shell', [route('edit', 'edit')])])])).toThrow(
      /entire final segment.*files\/\*\/edit/i,
    )
  })

  test('rejects two default children of the same parent', () => {
    expect(() => defineRoutes([index('a'), index('b')])).toThrow('"/" (a) and "/" (b)')
    expect(() => defineRoutes([route('projects', 'root', [index('a'), index('b')])])).toThrow(
      '"/projects" (a) and "/projects" (b)',
    )
  })

  test('rejects structural mistakes from untyped callers', () => {
    const cases: [unknown, RegExp][] = [
      [null, /array of declarations/i],
      [[null], /expected a route declaration/i],
      [[{ kind: 'other', file: 'x' }], /unknown.*kind/i],
      [[{ kind: 'route', file: 'x' }], /relative route path/i],
      [[{ kind: 'route', path: 'x', file: () => import('../../src/index') }], /module filename/i],
      [[{ kind: 'index', file: '  ' }], /module filename/i],
      [[{ kind: 'index', file: 'x', children: [] }], /index cannot have children/i],
      [[{ kind: 'layout', file: 'x', children: [], path: 'sub' }], /layout cannot declare a path/i],
      [[{ kind: 'index', file: 'x', path: '' }], /index cannot declare a path/i],
      [[{ kind: 'layout', file: 'x' }], /array of children/i],
      [[{ kind: 'route', file: 'x', path: 'x', children: null }], /array of children/i],
    ]

    for (const [input, error] of cases) {
      // @ts-expect-error Untyped config can contain invalid declaration data.
      expect(() => defineRoutes(input)).toThrow(error)
    }

    // @ts-expect-error An index cannot accept children, even from JavaScript.
    expect(() => index('index.tsx', [])).toThrow(/index cannot have children/i)
  })

  test('reports cyclic declarations', () => {
    const children: ReturnType<typeof layout>[] = []
    const shell = layout('shell.tsx', children)
    children.push(shell)

    expect(() => defineRoutes(children)).toThrow(/circular.*shell\.tsx/i)
  })
})
