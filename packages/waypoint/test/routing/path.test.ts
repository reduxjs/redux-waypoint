import { describe, expect, test } from 'vitest'

import { interpolatePath, matchPath } from '../../src/routing/path'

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

  test('accepts dotted names and decodes escaped dots only once', () => {
    const pattern = '/v1.0/report..txt/.hidden/.../%2Etxt/%252E'

    expect(interpolatePath(pattern, {})).toBe('/v1.0/report..txt/.hidden/.../.txt/%252E')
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

describe('matchPath', () => {
  test('matches the root and complete, case-sensitive static segments', () => {
    expect(matchPath('/', '/')).toEqual({})
    expect(matchPath('/docs/v1.0/', '/docs/v1.0/')).toEqual({})
    expect(matchPath('/Docs', '/docs')).toBeNull()
    expect(matchPath('/doc', '/docs')).toBeNull()
    expect(matchPath('/docs', '/docs/intro')).toBeNull()
    expect(matchPath('/docs/intro', '/docs')).toBeNull()
  })

  test.each([
    ['/café/:id', '/caf%C3%A9/42'],
    ['/caf%c3%a9/:id', '/caf%C3%A9/42'],
    ['/space here/:id/last ', '/space%20here/42/last%20'],
    ['/space%20here/:id/last%20', '/space%20here/42/last%20'],
    ['/a%2fb/%252F/:id/', '/a%2Fb/%252F/42/'],
    ['/%3F/%23/%25/:id', '/%3F/%23/%25/42'],
  ])('round-trips static segments in %j through a native URL', (pattern, expectedPathname) => {
    const href = interpolatePath(pattern, { id: '42' })
    const { pathname } = new URL(href, 'https://example.com')

    expect(pathname).toBe(expectedPathname)
    expect(matchPath(pattern, pathname)).toEqual({ id: '42' })
  })

  test('compares decoded static values exactly within their original boundaries', () => {
    expect(matchPath('/caf%C3%A9/a%2Fb', '/café/%61%2fb')).toEqual({})

    expect(matchPath('/a%2Fb', '/a/b')).toBeNull()
    expect(matchPath('/%252F', '/%2F')).toBeNull()
    expect(matchPath('/a', '/%41')).toBeNull()
    expect(matchPath('/café', '/cafe\u0301')).toBeNull()
    expect(matchPath('/%25', '/%')).toBeNull()
  })

  test('extracts multiple parameters in order and requires every segment', () => {
    const pattern = '/users/:userId/posts/:postId'

    expect(matchPath(pattern, '/users/7/posts/42')).toEqual({ userId: '7', postId: '42' })

    expect(matchPath(pattern, '/users/7/comments/42')).toBeNull()
    expect(matchPath(pattern, '/users/7/posts')).toBeNull()
    expect(matchPath(pattern, '/users/7/posts/')).toBeNull()
    expect(matchPath('/projects/:projectId', '/settings')).toBeNull()
  })

  test('distinguishes a trailing slash from a required or extra segment', () => {
    expect(matchPath('/files/:id/', '/files/42/')).toEqual({ id: '42' })
    expect(matchPath('/files/:id/', '/files/42')).toBeNull()
    expect(matchPath('/files/:id', '/files/42/')).toBeNull()
    expect(matchPath('/files/:id/', '/files//')).toBeNull()
    expect(matchPath('/:id', '/')).toBeNull()
  })

  test.each([
    ['a/b?c#d\\e', 'a%2Fb%3Fc%23d%5Ce'],
    ['%2F', '%252F'],
    ['café ☕', 'caf%C3%A9%20%E2%98%95'],
    ['😀', '%F0%9F%98%80'],
    ['report..txt', 'report..txt'],
    ['%2E', '%252E'],
    ['*:+', '*%3A%2B'],
    ['\t\r\n', '%09%0D%0A'],
  ])('round-trips %j through one parameter segment', (name, encoded) => {
    const pattern = '/files/:name/edit/'
    const pathname = interpolatePath(pattern, { name })

    expect(pathname).toBe(`/files/${encoded}/edit/`)
    expect(matchPath(pattern, pathname)).toEqual({ name })
  })

  test('accepts literal Unicode and treats a plus sign as path data', () => {
    expect(matchPath('/:text', '/café+☕')).toEqual({ text: 'café+☕' })
  })

  test('compares repeated names by their decoded values', () => {
    const pattern = '/:_id2/copy/:_id2'
    const params = { _id2: 'a/b' }

    expect(matchPath(pattern, interpolatePath(pattern, params))).toEqual(params)
    expect(matchPath(pattern, '/a%2fb/copy/%61%2Fb')).toEqual(params)

    expect(matchPath(pattern, '/a%2Fb/copy/A%2Fb')).toBeNull()
    expect(matchPath(pattern, '/a%2Fb/copy/a/b')).toBeNull()
  })

  test('captures prototype names as own properties', () => {
    const pattern = '/:constructor/:toString/:__proto__/:__proto__'
    const params = { constructor: 'a', toString: 'b', ['__proto__']: 'c' }
    const pathname = interpolatePath(pattern, params)
    const match = matchPath(pattern, pathname)

    expect(match).toStrictEqual(params)
    expect(Object.keys(match ?? {})).toContain('__proto__')

    expect(matchPath(pattern, '/a/b/c/d')).toBeNull()
  })

  test.each([
    '',
    'relative',
    'https://example.com',
    '//host',
    '/a/b',
    '/a?b',
    '/a#b',
    '/a\\b',
    '/a\tb',
    '/a\rb',
    '/a\nb',

    '/.',
    '/..',
    '/%2e',
    '/.%2E',
    '/%2E%2e',

    '/%',
    '/%2',
    '/%GG',
    '/%C3%28',
    '/%ED%A0%80',
    '/\uD800',
  ])('returns null for an invalid or non-matching pathname %j', (pathname) => {
    expect(matchPath('/:id', pathname)).toBeNull()
  })

  test('returns null for a non-string pathname from an untyped caller', () => {
    // @ts-expect-error Untyped callers can supply an invalid pathname.
    expect(matchPath('/:id', null)).toBeNull()
  })

  test.each(['relative', '/a//b', '/:bad-name', '/a/%2e'])(
    'rejects invalid pattern %j even when the pathname cannot match',
    (pattern) => {
      expect(() => matchPath(pattern, '')).toThrow()
    },
  )

  test.each(['/literal%', '/bad%FF', '/\uDFFF'])(
    'rejects invalid static encoding in both directions (%j)',
    (pattern) => {
      expect(() => interpolatePath(pattern, {})).toThrow(/invalid encoding/i)
      expect(() => matchPath(pattern, pattern)).toThrow(/invalid encoding/i)
    },
  )
})

describe('terminal splats', () => {
  test.each([
    ['/*', '/', ''],
    ['/*', '/images/logo.png', 'images/logo.png'],
    ['/files/*', '/files', ''],
    ['/files/*', '/files/', ''],
    ['/files/*', '/files/images/logo.png', 'images/logo.png'],
    ['/files/*', '/files/images/', 'images/'],
  ])('matches %j against %j', (pattern, pathname, remainder) => {
    expect(matchPath(pattern, pathname)).toEqual({ '*': remainder })
  })

  test('interpolates empty captures with a final slash', () => {
    expect(interpolatePath('/*', { '*': '' })).toBe('/')
    expect(interpolatePath('/files/*', { '*': '' })).toBe('/files/')
    expect(matchPath('/projects/:id/*', '/projects/42')).toEqual({ id: '42', '*': '' })
  })

  test('requires the complete prefix and all its named parameters', () => {
    const pattern = '/projects/:id/files/*'

    expect(matchPath(pattern, '/projects')).toBeNull()
    expect(matchPath(pattern, '/projects//files/a')).toBeNull()
    expect(matchPath(pattern, '/projects/42/filesystem/a')).toBeNull()
    expect(matchPath('/files/*', '/Files/a')).toBeNull()
  })

  test.each([
    ['', ''],
    ['images/logo.png', 'images/logo.png'],
    ['café ☕/😀/', 'caf%C3%A9%20%E2%98%95/%F0%9F%98%80/'],
    ['read?me/#v1/a\\b', 'read%3Fme/%23v1/a%5Cb'],
    ['%2F/%2e%2e', '%252F/%252e%252e'],
  ])('round-trips %j through native URL serialization', (remainder, encoded) => {
    const pattern = '/café/:projectId/*'
    const params = { projectId: 'a/b', '*': remainder }
    const href = interpolatePath(pattern, params)
    const { pathname } = new URL(href, 'https://example.com')

    expect(pathname).toBe(`/caf%C3%A9/a%2Fb/${encoded}`)
    expect(matchPath(pattern, pathname)).toEqual(params)
  })

  test('decodes encoded separators once and interpolates their canonical spelling', () => {
    const pattern = '/files/*'
    const match = matchPath(pattern, '/files/a%2Fb/%252F/dir%2f')

    expect(match).toEqual({ '*': 'a/b/%2F/dir/' })
    expect(interpolatePath(pattern, match!)).toBe('/files/a/b/%252F/dir/')
  })

  test('treats a percent-encoded star in the pattern as literal text', () => {
    expect(matchPath('/%2A/*', '/*/file')).toEqual({ '*': 'file' })
    expect(interpolatePath('/%2A/*', { '*': 'file' })).toBe('/*/file')
  })

  test.each(['/*/', '/files/*/edit', '/*/:id', '/*/*', '/files/**', '/prefix*', '/*tail', '/:id*'])(
    'rejects invalid splat pattern %j in both directions',
    (pattern) => {
      expect(() => interpolatePath(pattern, { '*': 'file' })).toThrow(/entire final segment/i)
      expect(() => matchPath(pattern, '/file')).toThrow(/entire final segment/i)
    },
  )

  test.each(['/', '/a', 'a//b', 'a//', '.', 'a/../b', 'a/./', 'bad/\uD800'])(
    'rejects invalid raw splat value %j',
    (value) => {
      expect(() => interpolatePath('/*', { '*': value })).toThrow()
    },
  )

  test.each([
    '/files//',
    '/files/a//b',
    '/files/.',
    '/files/a/%2e%2E/b',
    '/files/a/%',
    '/files/%FF',
    '/files/\uD800',
    '/files/%2Fhost',
    '/files/a%2F/b',
    '/files/a%2F..%2Fb',
    '/files/a%2F%2E',
  ])('rejects invalid pathname or unrepresentable splat %j', (pathname) => {
    expect(matchPath('/files/*', pathname)).toBeNull()
  })

  test('requires an own string value even for an empty splat', () => {
    // @ts-expect-error Untyped callers can omit the splat.
    expect(() => interpolatePath('/*', {})).toThrow(/missing parameter/i)
    expect(() => interpolatePath('/*', Object.create({ '*': 'file' }))).toThrow(/missing parameter/i)
    // @ts-expect-error Untyped callers can supply a non-string splat.
    expect(() => interpolatePath('/*', { '*': false })).toThrow(/string/i)
  })
})
