import { expectTypeOf, test } from 'vitest'

import { interpolatePath, matchPath } from '../../src/routing/path'

test('the literal pattern determines the required parameter object', () => {
  const pattern = '/users/:userId/posts/:postId'
  const path = interpolatePath(pattern, { userId: '7', postId: '42' })

  expectTypeOf(path).toEqualTypeOf<string>()

  // @ts-expect-error Both parameter values are required.
  interpolatePath(pattern, { userId: '7' })
  // @ts-expect-error Parameter names are case-sensitive.
  interpolatePath(pattern, { userId: '7', postID: '42' })
  // @ts-expect-error Inline parameter objects catch unexpected properties.
  interpolatePath(pattern, { userId: '7', postId: '42', tag: 'news' })
  // @ts-expect-error Each value must already be a string.
  interpolatePath(pattern, { userId: 7, postId: '42' })
})

test('static patterns accept an empty object', () => {
  interpolatePath('/settings', {})
  // @ts-expect-error There is no :section segment.
  interpolatePath('/settings', { section: 'account' })
})

test('a dynamic pattern accepts a dictionary of string values', () => {
  function buildPath(pattern: string, params: Record<string, string>) {
    return interpolatePath(pattern, params)
  }

  expectTypeOf(buildPath).returns.toEqualTypeOf<string>()
})

test('a successful match infers the required keys from the pattern alone', () => {
  const match = matchPath('/users/:userId/posts/:postId', '/users/7/posts/42')

  expectTypeOf(match).toEqualTypeOf<{ userId: string; postId: string } | null>()

  if (match !== null) {
    expectTypeOf(match.userId).toEqualTypeOf<string>()
    // @ts-expect-error A successful match only exposes the declared parameter names.
    expectTypeOf(match.id)
  }
})

test('static matches have no keys and repeated names produce one key', () => {
  expectTypeOf(matchPath('/', '/')).toEqualTypeOf<Record<string, never> | null>()
  expectTypeOf(matchPath('/:_Id2/:_Id2', '/a/a')).toEqualTypeOf<{ _Id2: string } | null>()
})

test('matching preserves unions and falls back to a dictionary for runtime patterns', () => {
  function either(pattern: '/users/:user' | '/posts/:post', pathname: string) {
    return matchPath(pattern, pathname)
  }

  function dynamic(pattern: string, pathname: string) {
    return matchPath(pattern, pathname)
  }

  expectTypeOf(either).returns.toEqualTypeOf<{ user: string } | { post: string } | null>()
  expectTypeOf(dynamic).returns.toEqualTypeOf<Record<string, string> | null>()
})

test('requires a splat string for interpolation and infers it on a match', () => {
  const pattern = '/projects/:projectId/*'
  const match = matchPath(pattern, '/projects/42')

  expectTypeOf(match).toEqualTypeOf<{ projectId: string; '*': string } | null>()

  interpolatePath(pattern, { projectId: '42', '*': '' })
  // @ts-expect-error An empty splat still requires the '*' property.
  interpolatePath(pattern, { projectId: '42' })
  // @ts-expect-error The splat is a slash-delimited string.
  interpolatePath('/*', { '*': ['assets'] })
})
