import { expectTypeOf, test } from 'vitest'

import { interpolatePath } from '../src/path.js'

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
