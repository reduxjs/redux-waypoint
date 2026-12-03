import { expectTypeOf, test } from 'vitest'

import { defineRoutes, index, layout, route } from '../../src/index'

test('helpers retain literal fragments, filenames, kinds and child declarations', () => {
  const home = index('./index.tsx')
  const project = route(':projectId', './project.tsx', [home])
  const shell = layout('./layout.tsx', [project])

  expectTypeOf(home.kind).toEqualTypeOf<'index'>()
  expectTypeOf(project.path).toEqualTypeOf<':projectId'>()
  expectTypeOf(shell.children[0].file).toEqualTypeOf<'./project.tsx'>()
  expectTypeOf(shell.children[0].children?.[0].file).toEqualTypeOf<'./index.tsx' | undefined>()

  const nodes = defineRoutes([shell])
  expectTypeOf(nodes).items.toExtend<{
    pattern: `/${string}`
    parentId: number | null
    kind: 'route' | 'layout' | 'index'
  }>()
})

test('accepts dynamic relative fragments and readonly declaration data', () => {
  const config = [{ kind: 'index', file: './root.tsx' }] as const
  defineRoutes(config)

  function declare(path: string) {
    return route(path, './dynamic.tsx')
  }

  expectTypeOf(declare).returns.toExtend<{ path: string }>()
})

test('catches invalid literal fragments and structural errors', () => {
  // @ts-expect-error Route fragments must be relative.
  route('/projects', './projects.tsx')
  // @ts-expect-error An empty path is not a route.
  route('', './empty.tsx')
  // @ts-expect-error Splats must be terminal.
  route('files/*/edit', './edit.tsx')
  // @ts-expect-error Module references are filenames.
  route('home', () => import('../../src/index'))
  // @ts-expect-error Layouts take an array of child declarations.
  layout('shell.tsx', index('home.tsx'))
  // @ts-expect-error Index declarations cannot have children.
  index('home.tsx', [])
  // @ts-expect-error A pathless layout cannot declare a path.
  defineRoutes([{ kind: 'layout', path: 'home', file: 'shell.tsx', children: [] }])
})
