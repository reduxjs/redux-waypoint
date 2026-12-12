import type { RouteManifest } from '../../src/index'

import { expectTypeOf, test } from 'vitest'

import { defineRoutes, route } from '../../src/index'
import { createRouteMatcher } from '../../src/routing/match-routes'

test('a successful match carries normalized nodes and decoded string parameters', () => {
  const nodes = defineRoutes([route('projects/:id/*', 'files')])
  const match = createRouteMatcher(nodes)('/projects/42/docs')

  expectTypeOf(match).toBeNullable()

  if (match !== null) {
    expectTypeOf(match.chain).toEqualTypeOf<RouteManifest>()
    expectTypeOf(match.params).toEqualTypeOf<Record<string, string>>()
  }
})

test('matching accepts only a normalized tree and a pathname string', () => {
  const declaration = route('projects', 'projects')

  // @ts-expect-error Raw declarations have no normalized pattern or parent ID.
  createRouteMatcher([declaration])
  // @ts-expect-error The matcher consumes a pathname string.
  createRouteMatcher(defineRoutes([declaration]))(new URL('https://example.com/projects'))
})
