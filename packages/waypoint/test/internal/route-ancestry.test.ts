import type { ReactNode } from 'react'

import type { RouteEntry, RouteView } from '../../src/navigation/route-data'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, test } from 'vitest'

import { useRouteData } from '../../src'
import { createDocumentReader, createRouteEntry, fixedRouteView } from '../../src/internal/selection'
import { isUnknownRouteAncestry, RouteDataProvider, UnknownAncestry } from '../../src/navigation/route-data'

/** The root layout's module, as the routes below it name it. */
type Root = { loader: () => { user: string } }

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

function unknown(children: ReactNode) {
  return createElement(UnknownAncestry, { children })
}

/**
 * The routes above `/projects/42/settings`: the root layout, the project route, and a pathless settings layout that
 * shares the project's pattern.
 */
function projectPage() {
  const reader = createDocumentReader()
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
})
