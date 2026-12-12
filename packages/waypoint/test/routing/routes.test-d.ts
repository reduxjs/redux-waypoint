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

  expectTypeOf(nodes).toExtend<RouteManifest<Pattern>>()
  expectTypeOf(nodes).items.toHaveProperty('pattern').toEqualTypeOf<Pattern>()
})

test('each filename retains only the patterns of its own declarations', () => {
  const routes = defineRoutes([
    route('projects/:projectId', './project.tsx', [
      index('./overview.tsx'),
      layout('./section.tsx', [route('tasks/:taskId', './task.tsx')]),
    ]),
    route('archive/:year', './archive.tsx', [index('./overview.tsx')]),
  ])

  type PatternFor<File extends string> = Extract<(typeof routes)[number], { file: File }>['pattern']

  expectTypeOf<PatternFor<'./project.tsx'>>().toEqualTypeOf<'/projects/:projectId'>()
  expectTypeOf<PatternFor<'./overview.tsx'>>().toEqualTypeOf<'/projects/:projectId' | '/archive/:year'>()
  expectTypeOf<PatternFor<'./section.tsx'>>().toEqualTypeOf<'/projects/:projectId'>()
  expectTypeOf<PatternFor<'./task.tsx'>>().toEqualTypeOf<'/projects/:projectId/tasks/:taskId'>()
  expectTypeOf<PatternFor<'./missing.tsx'>>().toBeNever()
  expectTypeOf(routes).toExtend<RouteManifest>()
})

test('leaves and readonly declaration data retain only their declared patterns', () => {
  const config = [{ kind: 'route', path: 'about', file: './about.tsx' }] as const
  const leaf = defineRoutes([route('about', './about.tsx', undefined)])

  expectTypeOf(defineRoutes(config)).toEqualTypeOf<typeof leaf>()
  expectTypeOf(leaf).items.toHaveProperty('file').toEqualTypeOf<'./about.tsx'>()
  expectTypeOf(leaf).items.toHaveProperty('pattern').toEqualTypeOf<'/about'>()
  expectTypeOf(defineRoutes([index('home')]))
    .items.toHaveProperty('pattern')
    .toEqualTypeOf<'/'>()
  expectTypeOf(defineRoutes([])).toEqualTypeOf<RouteManifest<never>>()
})

test('dynamic declarations widen only the affected branch', () => {
  function declare(path: string, file: string, declarations: Parameters<typeof defineRoutes>[0]) {
    const dynamic = route(path, './dynamic.tsx')
    const nested = defineRoutes([route('plugins', 'list', [dynamic]), route('about', 'about')])
    const unknownFile = defineRoutes([route('page', file)])

    expectTypeOf(defineRoutes([dynamic]))
      .items.toHaveProperty('pattern')
      .toEqualTypeOf<`/${string}`>()
    expectTypeOf(unknownFile).items.toHaveProperty('file').toEqualTypeOf<string>()
    expectTypeOf(unknownFile).items.toHaveProperty('pattern').toEqualTypeOf<'/page'>()
    expectTypeOf(defineRoutes(declarations)).toEqualTypeOf<RouteManifest>()
    expectTypeOf(nested).items.toHaveProperty('pattern').toEqualTypeOf<'/about' | '/plugins' | `/plugins/${string}`>()

    type Plugin = Extract<(typeof nested)[number], { file: './dynamic.tsx' }>
    expectTypeOf<Plugin['pattern']>().toEqualTypeOf<`/plugins/${string}`>()
  }

  expectTypeOf(declare).toBeFunction()
})

test('a recursive declaration type keeps its known prefix when traversal reaches the depth limit', () => {
  type Section = { kind: 'route'; file: './section.tsx'; path: 'section'; children?: Section[] }
  type Manifest = ReturnType<typeof defineRoutes<Section[]>>
  type Pattern = Manifest[number]['pattern']
  type Four = '/section/section/section/section'

  expectTypeOf<'/section'>().toExtend<Pattern>()
  expectTypeOf<'/unrelated'>().not.toExtend<Pattern>()
  expectTypeOf<'/section/unknown'>().not.toExtend<Pattern>()
  expectTypeOf<`${Four}${Four}${Four}${Four}/unknown`>().toExtend<Pattern>()
  expectTypeOf<string>().toExtend<Manifest[number]['file']>()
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
