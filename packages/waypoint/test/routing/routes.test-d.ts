import type { RouteManifest } from '../../src/index'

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
  expectTypeOf(nodes).items.toHaveProperty('pattern').toEqualTypeOf<'/' | '/:projectId'>()
  expectTypeOf(nodes).items.toExtend<{
    pattern: `/${string}`
    parentId: number | null
    kind: 'route' | 'layout' | 'index'
  }>()
})

test('composes each branch independently, keeping trailing slashes and inherited patterns', () => {
  const children = [index('overview'), route('files/*', 'files')]
  const nodes = defineRoutes([
    layout('shell', [
      index('home'),
      route('projects/', 'list', [layout('section', [route(':id', 'project', children)])]),
      route('teams/:teamId', 'team', [route('members/:userId/', 'member')]),
    ]),
  ])

  type Pattern =
    | '/'
    | '/projects/'
    | '/projects/:id'
    | '/projects/:id/files/*'
    | '/teams/:teamId'
    | '/teams/:teamId/members/:userId/'

  expectTypeOf(nodes).toEqualTypeOf<RouteManifest<Pattern>>()
})

test('leaves and readonly declaration data retain only their declared patterns', () => {
  const config = [{ kind: 'route', path: 'about', file: './about.tsx' }] as const
  const leaf = defineRoutes([route('about', './about.tsx', undefined)])

  expectTypeOf(defineRoutes(config)).toEqualTypeOf<RouteManifest<'/about'>>()
  expectTypeOf(leaf).toEqualTypeOf<RouteManifest<'/about'>>()
  expectTypeOf(defineRoutes([index('home')])).toEqualTypeOf<RouteManifest<'/'>>()
  expectTypeOf(defineRoutes([])).toEqualTypeOf<RouteManifest<never>>()
})

test('dynamic declarations widen only the affected branch', () => {
  function declare(path: string, declarations: Parameters<typeof defineRoutes>[0]) {
    const dynamic = route(path, './dynamic.tsx')
    const nested = defineRoutes([route('plugins', 'list', [dynamic]), route('about', 'about')])

    expectTypeOf(dynamic.path).toEqualTypeOf<string>()
    expectTypeOf(defineRoutes([dynamic])).toEqualTypeOf<RouteManifest>()
    expectTypeOf(defineRoutes(declarations)).toEqualTypeOf<RouteManifest>()
    expectTypeOf(nested).toEqualTypeOf<RouteManifest<'/about' | '/plugins' | `/plugins/${string}`>>()
  }

  expectTypeOf(declare).toBeFunction()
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
