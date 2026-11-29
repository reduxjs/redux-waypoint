import { expectTypeOf, test } from 'vitest'

import type { Params } from '../src/index.js'

test('infers required string properties from whole segments', () => {
  expectTypeOf<Params<'/projects/:projectId/edit'>>().toEqualTypeOf<{
    projectId: string
  }>()
  expectTypeOf<Params<'/users/:userId/posts/:postId'>>().toEqualTypeOf<{
    userId: string
    postId: string
  }>()
})

test('preserves name spelling and reuses repeated names', () => {
  expectTypeOf<Params<'/:_User2/:post_id/:_User2/'>>().toEqualTypeOf<{
    _User2: string
    post_id: string
  }>()
})

test('root and static paths take an empty object', () => {
  expectTypeOf<Params<'/'>>().toEqualTypeOf<Record<string, never>>()
  expectTypeOf<Params<'/about/us/'>>().toEqualTypeOf<Record<string, never>>()
  expectTypeOf<{ id: string }>().not.toExtend<Params<'/about'>>()
})

test('each pattern in a union has its own parameter object', () => {
  type Paths = '/projects/:projectId' | '/users/:userId'
  expectTypeOf<Params<Paths>>().toEqualTypeOf<
    { projectId: string } | { userId: string }
  >()
})

test('uses a string dictionary for a dynamic path or name', () => {
  expectTypeOf<Params<string>>().toEqualTypeOf<Record<string, string>>()
  expectTypeOf<Params<`/projects/${string}`>>().toEqualTypeOf<
    Record<string, string>
  >()
  expectTypeOf<Params<`/users/:${string}`>>().toEqualTypeOf<
    Record<string, string>
  >()
})

test('retains known keys alongside a dynamic segment', () => {
  type ProjectPath = `/projects/:projectId/${string}`
  expectTypeOf<Params<ProjectPath>>().toExtend<{ projectId: string }>()
  expectTypeOf<{ tag: string }>().not.toExtend<Params<ProjectPath>>()
})

test('rejects relative paths, empty segments, and raw URL suffixes', () => {
  expectTypeOf<
    Params<'' | 'projects/:id' | 'https://redux.js.org/'>
  >().toBeNever()
  expectTypeOf<Params<'//host' | '/users//:id'>>().toBeNever()
  expectTypeOf<Params<'/users?query' | '/users#section'>>().toBeNever()
  expectTypeOf<Params<'/a\\b' | '/a\tb' | '/a\rb' | '/a\nb'>>().toBeNever()
})

test('rejects malformed parameter names and unsupported syntax', () => {
  expectTypeOf<Params<'/:' | '/prefix:id' | '/:id/:bad.name'>>().toBeNever()
  expectTypeOf<Params<'/:9id' | '/:user-id' | '/:á' | '/:a:b'>>().toBeNever()
  expectTypeOf<Params<'/:id?' | '/files/*' | '/:id/*rest'>>().toBeNever()
})
