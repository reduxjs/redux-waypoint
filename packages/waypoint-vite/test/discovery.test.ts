import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { defineRoutes, index, layout, route } from '../../waypoint/src'
import { createRouteMatcher } from '../../waypoint/src/routing/match-routes'
import { interpolatePath } from '../../waypoint/src/routing/path'
import { componentExports } from '../src/component-files'
import { discoverRoutes } from '../src/discovery'

let root: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'waypoint-routes-'))
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

async function write(directory: string, names: string[]) {
  for (const name of names) {
    const path = join(root, directory, name)
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, '')
  }
}

test('only ErrorBoundary registers a component that exports no other managed feature', async () => {
  const file = join(root, 'Card.tsx')
  const view = 'export default function Card() { return null }'

  await writeFile(file, view + '\nexport function ErrorBoundary() { return null }')
  expect(componentExports(file)).toEqual({ loader: false, hasInputs: false, reexportsInputs: false })

  await writeFile(file, view + '\nexport function Error() { return null }')
  expect(componentExports(file)).toBeUndefined()
})

test('a props export does not register a managed component or affect loader discovery', async () => {
  const file = join(root, 'Card.tsx')
  const source = 'export default function Card() { return null }\nexport const props = {}'

  await writeFile(file, source)
  expect(componentExports(file)).toBeUndefined()

  await writeFile(file, source + '\nexport function loader() { return {} }')
  expect(componentExports(file)).toEqual({ loader: true, hasInputs: false, reexportsInputs: false })
})

test('discovery produces the explicit manifest, including indexes below layoutless directories', async () => {
  const names = [
    'layout.tsx',
    'index.tsx',
    'about.tsx',
    'Zoo.tsx',
    'projects/layout.server.tsx',
    'projects/index.tsx',
    'projects/[projectId]/index.server.jsx',
    'projects/[projectId]/edit.tsx',
    'projects/[projectId]/history/first.tsx',
    'projects/[projectId]/edit.schema.tsx',
    'projects/[projectId]/edit.server.ts',
    'projects/editor.client.tsx',
    'projects/badge.client.server.tsx',
    'projects/activity.server.tsx',
    'assets/logo.svg',
    '.scratch/broken.tsx',
    '[unused]/info.server.js',
  ]

  const expected = defineRoutes([
    layout('./pages/layout.tsx', [
      index('./pages/index.tsx'),
      route('Zoo', './pages/Zoo.tsx'),
      route('about', './pages/about.tsx'),
      route('projects', './pages/projects/layout.server.tsx', [
        index('./pages/projects/index.tsx'),
        route('activity', './pages/projects/activity.server.tsx'),
        route(':projectId', './pages/projects/[projectId]/index.server.jsx'),
        route(':projectId/edit', './pages/projects/[projectId]/edit.tsx'),
        route(':projectId/history/first', './pages/projects/[projectId]/history/first.tsx'),
      ]),
    ]),
  ])
  const directory = join(root, 'pages')

  for (const order of [names, [...names].reverse()]) {
    await write('pages', order)
    const manifest = discoverRoutes(root, directory)
    expect(manifest).toStrictEqual(expected)

    const match = createRouteMatcher(manifest)('/projects/a%2Fb/edit')
    expect(match?.chain.map(({ file }) => file)).toEqual([
      './pages/layout.tsx',
      './pages/projects/layout.server.tsx',
      './pages/projects/[projectId]/edit.tsx',
    ])
    expect(match?.params.projectId).toBe('a/b')

    await rm(directory, { recursive: true })
  }
})

test('only real destinations and layouts introduce nodes', async () => {
  const directory = join(root, 'routes')
  expect(discoverRoutes(root, directory)).toEqual([])

  await write('routes', ['docs.tsx', 'docs/topic.jsx', 'a/b/layout.tsx', 'a/b/c/index.tsx', 'loose/[id]/show.tsx'])
  const manifest = discoverRoutes(root, directory)

  expect(manifest).toStrictEqual(
    defineRoutes([
      route('docs', './routes/docs.tsx'),
      route('a/b', './routes/a/b/layout.tsx', [route('c', './routes/a/b/c/index.tsx')]),
      route('docs/topic', './routes/docs/topic.jsx'),
      route('loose/:id/show', './routes/loose/[id]/show.tsx'),
    ]),
  )
  expect(createRouteMatcher(manifest)('/loose/a')).toBeNull()
})

test('parameter directories with distinct destinations match their explicit declarations', async () => {
  await write('routes', ['[id]/edit.tsx', '[name]/[tab]/index.tsx'])
  const manifest = discoverRoutes(root, join(root, 'routes'))

  expect(manifest).toEqual(
    defineRoutes([route(':id/edit', './routes/[id]/edit.tsx'), route(':name/:tab', './routes/[name]/[tab]/index.tsx')]),
  )
  expect(createRouteMatcher(manifest)('/project/edit')?.chain.at(-1)?.file).toBe('./routes/[id]/edit.tsx')
})

test('a [...] directory matches the remaining path, including an empty path at the root or a prefix', async () => {
  await write('routes', ['files/[...]/index.server.tsx', '[...]/index.tsx'])
  const manifest = discoverRoutes(root, join(root, 'routes'))

  expect(manifest).toStrictEqual(
    defineRoutes([route('*', './routes/[...]/index.tsx'), route('files/*', './routes/files/[...]/index.server.tsx')]),
  )

  const match = createRouteMatcher(manifest)
  expect(match('/')?.params).toEqual({ '*': '' })
  expect(match('/other/page')?.params).toEqual({ '*': 'other/page' })
  expect(match('/files')?.params).toEqual({ '*': '' })
  expect(match('/files/')?.params).toEqual({ '*': '' })
  expect(match('/files/images/logo.png')?.params).toEqual({ '*': 'images/logo.png' })
})

test('layoutless directories compose named parameters and a final splat', async () => {
  await write('routes', ['projects/[projectId]/files/[...]/index.tsx'])
  const manifest = discoverRoutes(root, join(root, 'routes'))

  expect(manifest).toStrictEqual(
    defineRoutes([route('projects/:projectId/files/*', './routes/projects/[projectId]/files/[...]/index.tsx')]),
  )

  const match = createRouteMatcher(manifest)('/projects/a%2Fb/files/first%20draft%2Fnotes/%252F/')
  const params = { projectId: 'a/b', '*': 'first draft/notes/%2F/' }
  expect(match?.params).toEqual(params)
  expect(interpolatePath(manifest[0]!.pattern, params)).toBe('/projects/a%2Fb/files/first%20draft/notes/%252F/')
})

test('exact indexes, static pages and named parameters take precedence over splats inside layouts', async () => {
  await write('routes', [
    'layout.tsx',
    'index.tsx',
    '[...]/index.tsx',
    'files/layout.tsx',
    'files/index.tsx',
    'files/new.tsx',
    'files/[id]/index.tsx',
    'files/[...]/layout.server.jsx',
    'files/[...]/index.tsx',
  ])
  const manifest = discoverRoutes(root, join(root, 'routes'))

  expect(manifest).toStrictEqual(
    defineRoutes([
      layout('./routes/layout.tsx', [
        index('./routes/index.tsx'),
        route('*', './routes/[...]/index.tsx'),
        route('files', './routes/files/layout.tsx', [
          index('./routes/files/index.tsx'),
          route('new', './routes/files/new.tsx'),
          route('*', './routes/files/[...]/layout.server.jsx', [index('./routes/files/[...]/index.tsx')]),
          route(':id', './routes/files/[id]/index.tsx'),
        ]),
      ]),
    ]),
  )

  const match = createRouteMatcher(manifest)
  expect(match('/')?.chain.at(-1)?.file).toBe('./routes/index.tsx')
  expect(match('/files')?.chain.at(-1)?.file).toBe('./routes/files/index.tsx')
  expect(match('/files/new')?.chain.at(-1)?.file).toBe('./routes/files/new.tsx')
  expect(match('/files/42')?.params).toEqual({ id: '42' })
  expect(match('/files/docs/readme')?.chain.map(({ file }) => file)).toEqual([
    './routes/layout.tsx',
    './routes/files/layout.tsx',
    './routes/files/[...]/layout.server.jsx',
    './routes/files/[...]/index.tsx',
  ])
})

test('a reserved file and an ordinary directory of the same name have distinct URLs', async () => {
  await write('routes', ['layout.tsx', 'index.tsx', 'index/index.tsx', 'layout/index.tsx'])
  const manifest = discoverRoutes(root, join(root, 'routes'))

  expect(manifest.map(({ pattern }) => pattern)).toEqual(['/', '/', '/index', '/layout'])
})

test.each([
  [['index.tsx', 'index.api.ts'], /Duplicate index.*index\.api\.ts.*index\.tsx/],
  [['projects.api.js', 'projects/index.tsx'], /Ambiguous routes.*projects\.api\.js.*projects\/index\.tsx/],
  [['projects/layout.api.ts'], /layout\.api\.ts.*cannot be a layout/],
  [['index.tsx', 'index.jsx'], /Duplicate index.*index\.jsx.*index\.tsx/],
  [['pages/layout.tsx', 'pages/layout.jsx'], /Duplicate layout.*layout\.jsx.*layout\.tsx/],
  [['about.tsx', 'about.server.tsx'], /Duplicate about.*about\.server\.tsx.*about\.tsx/],
  [['layout.server.jsx', 'layout.tsx'], /Duplicate layout.*layout\.server\.jsx.*layout\.tsx/],
  [['index.server.tsx', 'index.server.jsx'], /Duplicate index.*index\.server\.jsx.*index\.server\.tsx/],
  [['about.server.tsx', 'about/index.tsx'], /Ambiguous routes.*about\.server\.tsx.*about\/index\.tsx/],
  [['about.tsx', 'about/index.tsx'], /Ambiguous routes.*about\.tsx.*about\/index\.tsx/],
  [['about.tsx', 'about/layout.tsx'], /Ambiguous routes.*about\.tsx.*about\/layout\.tsx/],
  [['[id]/view.tsx', '[name]/view.tsx'], /Ambiguous routes.*:id\/view.*\[id\]\/view.*:name\/view.*\[name\]\/view/],
  [['[...]/index.tsx', '[...]/index.server.tsx'], /Duplicate index.*index\.server\.tsx.*index\.tsx/],
  [['[id]/[...]/index.tsx', '[name]/[...]/index.tsx'], /Ambiguous routes.*:id\/\*.*:name\/\*/],
  [['[...rest]/index.tsx'], /Invalid route name.*\[\.\.\.rest\]/],
  [['[...].tsx'], /Invalid route name.*\[\.\.\.\]\.tsx/],
  [['files/[...]/edit.tsx'], /splat must occupy the entire final segment.*\/files\/\*\/edit/],
  [['[...]/layout.tsx', '[...]/[id]/index.tsx'], /splat must occupy the entire final segment.*\/\*\/:id/],
  [['[...]/[...]/index.tsx'], /splat must occupy the entire final segment.*\/\*\/\*/],
  [['[9bad]/index.tsx'], /Invalid route name.*\[9bad\]/],
  [['[id].tsx'], /Invalid route name.*\[id\]\.tsx/],
  [['(group)/index.tsx'], /Invalid route name.*\(group\)/],
  [['projects.edit.tsx'], /Invalid route name.*projects\.edit\.tsx/],
] as const)('diagnoses invalid routes %j', async (names, message) => {
  await write('pages', [...names])

  expect(() => discoverRoutes(root, join(root, 'pages'))).toThrow(message)
})
