import type { ReactNode } from 'react'

import type { RouteEntry, RouteView } from '../../src/navigation/route-data'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'

import { useRouteData } from '../../src'
import { createSelectionReader, createRouteEntry, fixedRouteView } from '../../src/internal/route-selection'
import {
  isUnknownRouteAncestry,
  RouteAncestry,
  RouteDataProvider,
  UnknownAncestry,
  useEnclosingRoutes,
} from '../../src/navigation/route-data'

/** The root layout's module, as the routes below it name it. */
type Root = { loader: () => { user: string } }

/** A layout that a route tree can reuse at more than one level. */
type Frame = { loader: () => { depth: string } }

/** The project route's module, as the routes below it name it. */
type Project = { loader: () => { name: string } }

const noInputs = { params: {}, search: {} }

/** A route below the routes that enclose it, with a view that renders its loader data. */
type ShownEntry = { route: RouteEntry; view: RouteView }

function shown(route: RouteEntry): ShownEntry {
  const loaderData = route.record?.loaderData ?? {}

  return { route, view: fixedRouteView({ data: {}, loaderData }) }
}

/** Render `children` below each of `routes`, from the root. */
function below(routes: readonly ShownEntry[], children: ReactNode): ReactNode {
  return routes.reduceRight<ReactNode>(
    (content, { route, view }) => createElement(RouteDataProvider, { route, view, children: content }),
    children,
  )
}

function ancestry(depth: number, children: ReactNode) {
  return createElement(RouteAncestry, { depth, children })
}

function unknown(children: ReactNode) {
  return createElement(UnknownAncestry, { children })
}

/**
 * The routes above `/projects/42/settings`: the root layout, the project route, and a pathless settings layout that
 * shares the project's pattern.
 */
function projectPage() {
  const reader = createSelectionReader()
  const root = createRouteEntry({ kind: 'layout', pattern: '/' }, 'root.tsx', noInputs, { user: 'Ada' }, reader)
  const project = createRouteEntry(
    { kind: 'route', pattern: '/projects/:id' },
    'project.tsx',
    { params: { id: '42' }, search: {} },
    { name: 'Waypoint' },
    reader,
  )
  const settings = createRouteEntry({ kind: 'layout', pattern: '/projects/:id' }, 'settings.tsx', noInputs, {}, reader)

  return [shown(root), shown(project), shown(settings)]
}

function EnclosingFiles() {
  return createElement(
    'p',
    null,
    useEnclosingRoutes()
      .map((route) => route.file)
      .join(' > '),
  )
}

function ProjectName() {
  return createElement('p', null, useRouteData<Project>('/projects/:id').loaderData.name)
}

function UserName() {
  return createElement('p', null, useRouteData<Root>('/').loaderData.user)
}

/** The error that rendering `content` throws. */
function thrownWhileRendering(content: ReactNode) {
  try {
    renderToStaticMarkup(createElement('div', null, content))
  } catch (error) {
    return error
  }

  throw new Error('Expected the render to throw')
}

describe('RouteAncestry', () => {
  test('gives its content only the routes above the given depth', () => {
    const routes = projectPage()

    expect(renderToStaticMarkup(below(routes, ancestry(2, createElement(EnclosingFiles))))).toBe(
      '<p>root.tsx &gt; project.tsx</p>',
    )
  })

  test('a pattern that a pathless layout below the depth shares is no longer ambiguous', () => {
    const routes = projectPage()

    expect(() => renderToStaticMarkup(below(routes, createElement(ProjectName)))).toThrow(
      'The pattern "/projects/:id" names more than one enclosing route',
    )
    expect(renderToStaticMarkup(below(routes, ancestry(2, createElement(ProjectName))))).toBe('<p>Waypoint</p>')
  })

  test('a route at or below the depth isn’t found', () => {
    const routes = projectPage()

    expect(() => renderToStaticMarkup(below(routes, ancestry(1, createElement(ProjectName))))).toThrow(
      'No enclosing route has the pattern "/projects/:id". Enclosing routes: "/" (root.tsx).',
    )
    expect(renderToStaticMarkup(below(routes, ancestry(1, createElement(UserName))))).toBe('<p>Ada</p>')
  })

  test('a depth of every enclosing route changes nothing', () => {
    const routes = projectPage()

    expect(renderToStaticMarkup(below(routes, ancestry(3, createElement(EnclosingFiles))))).toBe(
      '<p>root.tsx &gt; project.tsx &gt; settings.tsx</p>',
    )
  })

  test('a file reused at two depths reads the routes above the occurrence the depth names', () => {
    const reader = createSelectionReader()
    const outer = createRouteEntry({ kind: 'layout', pattern: '/' }, 'frame.tsx', noInputs, { depth: 'outer' }, reader)
    const project = createRouteEntry(
      { kind: 'route', pattern: '/projects/:id' },
      'project.tsx',
      { params: { id: '42' }, search: {} },
      { name: 'Waypoint' },
      reader,
    )
    const inner = createRouteEntry(
      { kind: 'layout', pattern: '/projects/:id' },
      'frame.tsx',
      noInputs,
      { depth: 'inner' },
      reader,
    )
    const routes = [shown(outer), shown(project), shown(inner)]

    function FrameDepth() {
      return createElement('p', null, useRouteData<Frame>('/').loaderData.depth)
    }

    // The inner occurrence reads both routes above it, including the outer occurrence of its own file.
    expect(renderToStaticMarkup(below(routes, ancestry(2, createElement(FrameDepth))))).toBe('<p>outer</p>')
    expect(renderToStaticMarkup(below(routes, ancestry(2, createElement(ProjectName))))).toBe('<p>Waypoint</p>')

    // The outer occurrence has no routes above it.
    expect(() => renderToStaticMarkup(below(routes, ancestry(0, createElement(FrameDepth))))).toThrow(
      'No enclosing route has the pattern "/". Enclosing routes: none.',
    )
  })
})

describe('UnknownAncestry', () => {
  test('makes useRouteData throw an error that isUnknownRouteAncestry recognizes', () => {
    const error = thrownWhileRendering(below(projectPage(), unknown(createElement(UserName))))

    expect(error).toHaveProperty('message', 'Can’t read "/" where the enclosing routes aren’t known.')
    expect(isUnknownRouteAncestry(error)).toBe(true)
  })

  test('isUnknownRouteAncestry doesn’t recognize other errors, like a missing route', () => {
    const [root] = projectPage()
    const error = thrownWhileRendering(below([root!], createElement(ProjectName)))

    expect(error).toHaveProperty('message', expect.stringContaining('No enclosing route has the pattern'))
    expect(isUnknownRouteAncestry(error)).toBe(false)
    expect(isUnknownRouteAncestry(new Error('Can’t read "/" where the enclosing routes aren’t known.'))).toBe(false)
  })

  test('a route rendered inside it keeps the ancestry unknown', () => {
    const [root] = projectPage()
    const error = thrownWhileRendering(unknown(below([root!], createElement(UserName))))

    expect(isUnknownRouteAncestry(error)).toBe(true)
  })

  test('an ErrorBoundary’s ancestry inside it stays unknown', () => {
    const error = thrownWhileRendering(below(projectPage(), unknown(ancestry(1, createElement(UserName)))))

    expect(isUnknownRouteAncestry(error)).toBe(true)
  })
})
