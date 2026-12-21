import type { MatchedRouteIdentity } from '../../src/routing/route-lookup'
import type { RouteDeclaration } from '../../src/routing/route-tree'

import { describe, expect, test } from 'vitest'

import { defineRoutes, index, layout, route } from '../../src/index'
import { createRouteMatcher } from '../../src/routing/match-routes'
import { findMatchedRoute, routesAbove, serverOnlyRouteError } from '../../src/routing/route-lookup'

/** The matched chain for `pathname`, from the root, as the request handler and the browser receive it. */
function matchedChain(declarations: readonly RouteDeclaration[], pathname: string) {
  const match = createRouteMatcher(defineRoutes(declarations))(pathname)
  if (!match) throw new Error(`Expected "${pathname}" to match`)

  return match.chain
}

/** Describe each route as `kind pattern file`, so an assertion reads like the route tree it checks. */
function describeRoutes(routes: readonly MatchedRouteIdentity[]) {
  return routes.map(({ kind, pattern, file }) => `${kind} ${pattern} ${file}`)
}

describe('findMatchedRoute', () => {
  const projects = [
    layout('shell', [route('projects/:id', 'project', [route('members', 'members', [index('member-list')])])]),
  ]

  test('finds the immediate parent and a distant ancestor by their full patterns', () => {
    const chain = matchedChain(projects, '/projects/7/members')
    const above = routesAbove(chain, 'member-list')

    expect(findMatchedRoute(above, '/projects/:id/members').file).toBe('members')
    expect(findMatchedRoute(above, '/projects/:id').file).toBe('project')
    expect(findMatchedRoute(above, '/').file).toBe('shell')
  })

  test('names the layout, not the index, when a layout and its index share a pattern', () => {
    const chain = matchedChain([layout('shell', [index('home')])], '/')

    expect(describeRoutes(chain)).toEqual(['layout / shell', 'index / home'])
    expect(findMatchedRoute(chain, '/').file).toBe('shell')
  })

  test('never names an index, and says so when only an index has the pattern', () => {
    const chain = matchedChain([index('home')], '/')

    expect(() => findMatchedRoute(chain, '/')).toThrowError(
      'No enclosing route has the pattern "/". Enclosing routes: none. An index route shares its parent’s pattern, ' +
        'and a lookup never names one: an index receives its own data as props.',
    )
  })

  test('lists the enclosing routes, but not their indexes, when no route has the pattern', () => {
    const chain = matchedChain(projects, '/projects/7/members')

    expect(() => findMatchedRoute(chain, '/teams/:id')).toThrowError(
      'No enclosing route has the pattern "/teams/:id". Enclosing routes: "/" (shell), "/projects/:id" (project), ' +
        '"/projects/:id/members" (members).',
    )
  })

  test('matches the declared pattern exactly, so a URL or another parameter name finds nothing', () => {
    const chain = matchedChain(projects, '/projects/7/members')

    expect(() => findMatchedRoute(chain, '/projects/7')).toThrowError(
      'No enclosing route has the pattern "/projects/7"',
    )
    expect(() => findMatchedRoute(chain, '/projects/:projectId')).toThrowError(
      'No enclosing route has the pattern "/projects/:projectId"',
    )
  })

  test('refuses to choose between a route and a pathless layout that shares its pattern', () => {
    const chain = matchedChain(
      [route('projects/:id', 'project', [layout('tabs', [route('members', 'members')])])],
      '/projects/7/members',
    )

    expect(() => findMatchedRoute(routesAbove(chain, 'members'), '/projects/:id')).toThrowError(
      'The pattern "/projects/:id" names more than one enclosing route: "/projects/:id" (project), "/projects/:id" ' +
        '(tabs). Read a pathless layout’s data through its own props, or give it a path of its own.',
    )
  })

  test('refuses to choose between a root layout and a pathless layout inside it', () => {
    const chain = matchedChain([layout('shell', [layout('frame', [index('home')])])], '/')

    expect(() => findMatchedRoute(chain, '/')).toThrowError('The pattern "/" names more than one enclosing route')
  })

  test('names the outermost occurrence of a file that encloses itself, since every occurrence has the same data', () => {
    const chain = matchedChain([layout('panel', [layout('panel', [index('home')])])], '/')
    const target = findMatchedRoute(chain, '/')

    expect(target).toBe(chain[0])
    expect(target).not.toBe(chain[1])
  })

  test('distinct IDs identify pathless layouts even when their pattern is ambiguous', () => {
    const chain = [
      { kind: 'layout', pattern: '/', file: 'app.tsx', routeId: 'shell' },
      { kind: 'layout', pattern: '/', file: 'nav.tsx', routeId: 'tabs' },
      { kind: 'index', pattern: '/', file: 'index.tsx', routeId: 'home' },
    ] as const

    expect(findMatchedRoute(chain, 'shell')).toBe(chain[0])
    expect(findMatchedRoute(chain, 'tabs')).toBe(chain[1])
    expect(() => findMatchedRoute(chain, '/')).toThrow('more than one enclosing route')
    expect(() => findMatchedRoute(chain, 'home')).toThrow('The index route "home" receives its own data as props')
    expect(() => findMatchedRoute(chain, 'app.tsx')).toThrow('Enclosing route IDs: "shell", "tabs".')
    expect(() => findMatchedRoute(routesAbove(chain, 'nav.tsx'), 'tabs')).toThrow(
      'No enclosing route has routeId "tabs"',
    )
  })

  test('an ID finds the outermost enclosing mount across patterns and never guesses an unnamed route', () => {
    const chain = [
      { kind: 'route', pattern: '/projects', file: 'project', routeId: 'project' },
      { kind: 'layout', pattern: '/projects', file: 'frame' },
      { kind: 'route', pattern: '/projects/:id', file: 'project', routeId: 'project' },
    ] as const

    expect(findMatchedRoute(chain, 'project')).toBe(chain[0])
    expect(findMatchedRoute(chain.slice(1), 'project')).toBe(chain[2])
    expect(() => findMatchedRoute(chain, 'frame')).toThrow('Check the routeId export')
    expect(() => findMatchedRoute(chain, '')).toThrow('No enclosing route has routeId')
  })

  test('accepts any route description that has a kind, pattern and file', () => {
    const routes = [
      { kind: 'route', pattern: '/projects/:id', file: 'project', record: 'project data' },
      { kind: 'index', pattern: '/projects/:id', file: 'overview', record: 'overview data' },
    ] as const

    expect(findMatchedRoute(routes, '/projects/:id').record).toBe('project data')
  })
})

describe('routesAbove', () => {
  test('returns the routes above a file, from the root', () => {
    const chain = matchedChain(
      [layout('shell', [route('projects/:id', 'project', [index('overview')])])],
      '/projects/7',
    )

    expect(describeRoutes(routesAbove(chain, 'overview'))).toEqual(['layout / shell', 'route /projects/:id project'])
    expect(routesAbove(chain, 'shell')).toEqual([])
  })

  test('stops above the first occurrence of a file that occurs more than once', () => {
    const chain = matchedChain(
      [layout('shell', [layout('panel', [route('projects/:id', 'project', [index('panel')])])])],
      '/projects/7',
    )

    expect(describeRoutes(chain)).toEqual([
      'layout / shell',
      'layout / panel',
      'route /projects/:id project',
      'index /projects/:id panel',
    ])
    expect(describeRoutes(routesAbove(chain, 'panel'))).toEqual(['layout / shell'])
  })

  test('returns every route for a file that isn’t in the chain', () => {
    const chain = matchedChain([layout('shell', [index('home')])], '/')

    expect(routesAbove(chain, 'elsewhere')).toBe(chain)
  })
})

test('a server-only route’s error names its pattern and where to read its data instead', () => {
  expect(serverOnlyRouteError('/projects/:id').message).toBe(
    'The route "/projects/:id" renders only on the server, so code that runs in the browser can’t read its data. ' +
      'Read it in the select of a server-only route, or pass what the browser needs down as props.',
  )
})
