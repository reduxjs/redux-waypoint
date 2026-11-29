import { describe, expect, test } from 'vitest'

import { interpolatePath } from '../src/path'

describe('interpolatePath', () => {
  test('preserves root, static segments, escapes, and trailing slashes', () => {
    expect(interpolatePath('/', {})).toBe('/')
    expect(interpolatePath('/docs/release-notes/v1.0/%2F/', {})).toBe('/docs/release-notes/v1.0/%2F/')
  })

  test('fills each named segment and preserves the surrounding path', () => {
    const path = interpolatePath('/users/:userId/posts/:postId/edit/', {
      postId: '17',
      userId: '42',
    })

    expect(path).toBe('/users/42/posts/17/edit/')
  })

  test.each(['/.', '/a/../b', '/%2e/b', '/a/%2E', '/a/.%2e/', '/%2E./b', '/a/%2e%2E', '/%2E%2e/b'])(
    'rejects the static dot segment in %s',
    (pattern) => {
      expect(() => interpolatePath(pattern, {})).toThrow(/invalid dot segment/i)
    },
  )

  test('preserves dotted names and escapes that do not form dot segments', () => {
    const pattern = '/v1.0/report..txt/.hidden/.../%2Etxt/%252E'
    expect(interpolatePath(pattern, {})).toBe(pattern)
  })

  test('reuses a value wherever the same parameter name appears', () => {
    expect(interpolatePath('/:_id2/copy/:_id2', { _id2: 'abc' })).toBe('/abc/copy/abc')
  })

  test('reads only parameters requested by the pattern', () => {
    const params = { projectId: '42', tag: 'draft' }

    expect(interpolatePath('/projects/:projectId', params)).toBe('/projects/42')
  })

  test('can use parameter names found on Object.prototype', () => {
    const path = interpolatePath('/:constructor/:toString/:__proto__', {
      constructor: 'a',
      toString: 'b',
      ['__proto__']: 'c',
    })

    expect(path).toBe('/a/b/c')
  })

  test.each([
    ['a/b?c#d\\e', '/files/a%2Fb%3Fc%23d%5Ce'],
    ['%2F', '/files/%252F'],
    ['café ☕', '/files/caf%C3%A9%20%E2%98%95'],
    ['report..txt', '/files/report..txt'],
  ])('encodes the raw value %j as one URL segment', (value, expected) => {
    expect(interpolatePath('/files/:name', { name: value })).toBe(expected)
  })

  test.each<[string, RegExp]>([
    ['', /absolute path/i],
    ['projects/:id', /absolute path/i],
    ['https://example.com/:id', /absolute path/i],
    ['//example.com', /empty segment/i],
    ['/projects//:id', /empty segment/i],
    ['/projects?sort=name', /unsupported character/i],
    ['/projects#top', /unsupported character/i],
    ['/docs\\edit', /unsupported character/i],
    ['/docs\tand\nexamples', /unsupported character/i],
    ['/files/*', /unsupported character/i],
    ['/users/:id?', /unsupported character/i],
    ['/users/:', /invalid segment/i],
    ['/users/:1id', /invalid segment/i],
    ['/users/:bad-name', /invalid segment/i],
    ['/users/user:id', /invalid segment/i],
    ['/users/:one:two', /invalid segment/i],
  ])('rejects unsupported path pattern %j', (pattern, message) => {
    expect(() => interpolatePath(pattern, {})).toThrow(message)
  })

  test('explains when the pattern is not a string', () => {
    // @ts-expect-error Untyped callers can supply an invalid pattern.
    expect(() => interpolatePath(null, {})).toThrow(/pattern.*string/i)
  })

  test('identifies the missing parameter when other values are present', () => {
    const params = { userId: '7' }

    // @ts-expect-error Untyped callers can omit a required parameter.
    expect(() => interpolatePath('/:userId/:postId', params)).toThrow(/postId/)
  })

  test('requires a value supplied by the caller, even for prototype keys', () => {
    // @ts-expect-error The inherited toString method is not a path parameter.
    expect(() => interpolatePath('/:toString', {})).toThrow(/toString/)

    const inherited = Object.create({ userId: '7' })
    expect(() => interpolatePath('/:userId', inherited)).toThrow(/userId/)
  })

  test.each([null, undefined, '42', 42])('rejects a non-object parameter bag (%j)', (params) => {
    // @ts-expect-error Untyped callers can supply an invalid parameter bag.
    expect(() => interpolatePath('/:id', params)).toThrow(/param|object/i)
  })

  test('rejects an array passed as a parameter bag', () => {
    // @ts-expect-error Untyped callers can supply a list in place of an object.
    expect(() => interpolatePath('/', [])).toThrow(/param|object/i)
  })

  test.each([null, undefined, 42, false])('identifies a non-string parameter value (%j)', (id) => {
    // @ts-expect-error Untyped callers can supply non-string values.
    expect(() => interpolatePath('/:projectId', { projectId: id })).toThrow(/projectId/)
  })

  test.each([
    ['', /name.*non-empty/i],
    ['.', /name.*dot segment/i],
    ['..', /name.*dot segment/i],
    ['\uD800', /name.*unicode/i],
  ] as const)('rejects a value that cannot form one URL segment (%j)', (name, message) => {
    expect(() => interpolatePath('/files/:name', { name })).toThrow(message)
  })
})
