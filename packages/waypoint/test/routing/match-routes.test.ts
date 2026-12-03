import { describe, expect, test } from 'vitest'

import { defineRoutes, index, layout, route } from '../../src/index'
import { createRouteMatcher } from '../../src/routing/match-routes'

describe('matching a route tree', () => {
  test('returns the original nodes from the root through the destination', () => {
    const tree = defineRoutes([
      layout('root', [
        index('home'),
        route('projects', 'projects', [
          layout('project-shell', [index('project-list'), route(':projectId', 'project', [route('edit', 'editor')])]),
        ]),
      ]),
    ])
    const match = createRouteMatcher(tree)

    expect(match('/')).toEqual({ chain: [tree[0], tree[1]], params: {} })
    expect(match('/projects')).toEqual({ chain: [tree[0], tree[2], tree[3], tree[4]], params: {} })
    expect(match('/projects/42')).toEqual({
      chain: [tree[0], tree[2], tree[3], tree[5]],
      params: { projectId: '42' },
    })

    const edit = match('/projects/42/edit')
    const expectedChain = [tree[0], tree[2], tree[3], tree[5], tree[6]]

    expect(edit?.chain).toHaveLength(expectedChain.length)
    expectedChain.forEach((node, depth) => expect(edit?.chain[depth]).toBe(node))
    expect(edit?.params).toEqual({ projectId: '42' })
  })

  test('a layout alone never supplies a destination', () => {
    const tree = defineRoutes([layout('root', [route('about', 'about'), layout('nested', [])])])
    const match = createRouteMatcher(tree)

    expect(match('/')).toBeNull()
    expect(match('/missing')).toBeNull()
    expect(createRouteMatcher([])('/')).toBeNull()
  })

  test('uses the original slash boundaries to select the destination of a splat', () => {
    const tree = defineRoutes([
      route('files/*', 'files', [layout('shell', [index('file-index')])]),
      route('files/a/b', 'literal'),
    ])
    const match = createRouteMatcher(tree)

    expect(match('/files/a/b')).toEqual({ chain: [tree[3]], params: {} })
    expect(match('/files/a%2Fb')).toEqual({ chain: tree.slice(0, 3), params: { '*': 'a/b' } })
    expect(match('/files/a%252Fb/')).toEqual({ chain: tree.slice(0, 3), params: { '*': 'a%2Fb/' } })
  })

  test('preserves Unicode, case, trailing slashes and repeated parameter constraints', () => {
    const tree = defineRoutes([route('café/:name/:name/', 'pair')])
    const match = createRouteMatcher(tree)

    expect(match('/caf%C3%A9/a%2Fb/a%2fb/')).toEqual({ chain: tree, params: { name: 'a/b' } })
    expect(match('/café/☕/%E2%98%95/')).toEqual({ chain: tree, params: { name: '☕' } })
    expect(match('/Café/a/a/')).toBeNull()
    expect(match('/café/a/b/')).toBeNull()
    expect(match('/café/a/a')).toBeNull()
  })

  test.each(['relative', '//host', '/a//b', '/%FF', '/bad%', '/a/%2E%2E', '/a?query', '/a#fragment'])(
    'returns null for malformed or invalid pathname %j even with a catch-all',
    (pathname) => {
      expect(createRouteMatcher(defineRoutes([route('*', 'catch-all')]))(pathname)).toBeNull()
    },
  )
})

describe('ranking destinations', () => {
  const staticRoute = route('projects/new', 'new-project')
  const dynamicRoute = route('projects', 'projects', [layout('shell', [route(':projectId', 'project')])])
  const splatRoute = route('projects/*', 'project-files')

  test.each([
    { declarations: [splatRoute, dynamicRoute, staticRoute] },
    { declarations: [staticRoute, dynamicRoute, splatRoute] },
  ])('prefers static, then named, then splat segments across branches', ({ declarations }) => {
    const tree = defineRoutes(declarations)
    const match = createRouteMatcher(tree)

    expect(match('/projects/new')?.chain.at(-1)?.file).toBe('new-project')
    expect(match('/projects/42')?.params).toEqual({ projectId: '42' })
    expect(match('/projects/42/edit')?.params).toEqual({ '*': '42/edit' })
  })

  test('compares segment kinds at the first differing URL position', () => {
    const tree = defineRoutes([route(':section/edit', 'dynamic-first'), route('projects/:action', 'static-first')])
    const match = createRouteMatcher(tree)

    expect(match('/projects/edit')).toEqual({ chain: [tree[1]], params: { action: 'edit' } })
  })

  test('prefers exact endings over empty splats at the root and at a prefix', () => {
    const tree = defineRoutes([
      route('*', 'fallback'),
      index('home'),
      route('files/*', 'files'),
      route('files', 'bare'),
      route('files/', 'slash'),
    ])
    const match = createRouteMatcher(tree)

    expect(match('/')).toEqual({ chain: [tree[1]], params: {} })
    expect(match('/files')).toEqual({ chain: [tree[3]], params: {} })
    expect(match('/files/')).toEqual({ chain: [tree[4]], params: {} })
  })

  test('an exact ending wins after an equally specific named prefix', () => {
    const tree = defineRoutes([route('files/:folder/*', 'children'), route('files/:name', 'folder')])
    const match = createRouteMatcher(tree)

    expect(match('/files/docs')).toEqual({ chain: [tree[1]], params: { name: 'docs' } })
  })

  test('adding a lower-ranked exact match preserves the winning splat in every declaration order', () => {
    const files = route('files/*', 'files.tsx')
    const docs = route('files/docs/*', 'docs.tsx')
    const generic = route(':section/:id', 'generic.tsx')

    for (const declarations of [
      [files, docs],
      [docs, files],
      [files, docs, generic],
      [files, generic, docs],
      [docs, files, generic],
      [docs, generic, files],
      [generic, files, docs],
      [generic, docs, files],
    ]) {
      const match = createRouteMatcher(defineRoutes(declarations))('/files/docs')

      expect(match?.chain.at(-1)?.file).toBe('docs.tsx')
      expect(match?.params).toEqual({ '*': '' })
    }
  })

  test('only diagnoses ambiguity among the best matches for the requested pathname', () => {
    const tree = defineRoutes([route('projects/:a', 'first'), route('projects/:b', 'second'), staticRoute])
    const match = createRouteMatcher(tree)

    expect(match('/projects/new')).toEqual({ chain: [tree[2]], params: {} })
    expect(() => match('/projects/7')).toThrow(/ambiguous/i)
  })

  test('considers a tied pattern only when its repeated parameters agree', () => {
    const tree = defineRoutes([route(':id/:id', 'same'), route(':from/:to', 'pair')])
    const match = createRouteMatcher(tree)

    expect(match('/x/y')).toEqual({ chain: [tree[1]], params: { from: 'x', to: 'y' } })
    expect(() => match('/x/%78')).toThrow(/ambiguous/i)
  })

  test('diagnoses static patterns with equivalent decoded text', () => {
    const tree = defineRoutes([route('caf%C3%A9', 'encoded'), route('café', 'literal')])
    const match = createRouteMatcher(tree)

    expect(() => match('/café')).toThrow(/ambiguous.*caf%C3%A9.*encoded.*café.*literal/i)
  })

  test('an index can supersede its ancestor while still tying a destination on a different branch', () => {
    const declarations = [
      route('posts/:postId', 'parent', [layout('shell', [index('post-index')])]),
      layout('other-shell', [route('posts/:id', 'other-post')]),
    ]

    for (const siblings of [declarations, [...declarations].reverse()]) {
      const tree = defineRoutes(siblings)
      const match = createRouteMatcher(tree)

      expect(() => match('/posts/42')).toThrow(/ambiguous/i)
    }
  })

  test('reports competing indexes under separate pathless layouts sharing a parent', () => {
    const tree = defineRoutes([
      route('projects', 'projects', [layout('tabs', [index('overview')]), layout('feed', [index('activity')])]),
    ])
    const match = createRouteMatcher(tree)

    expect(() => match('/projects')).toThrow(/ambiguous/i)
  })
})
