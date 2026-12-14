import { describe, expect, test } from 'vitest'

import { createCookie } from '../src'

describe('reading request cookies', () => {
  const theme = createCookie('theme')

  test('uses only the supplied Cookie header and matches names exactly', () => {
    expect(theme.get(new Request('https://example.com'))).toBeUndefined()
    expect(theme.get(new Headers({ Cookie: 'Theme=light; mytheme=dark', 'Set-Cookie': 'theme=red' }))).toBeUndefined()
  })

  test.each([
    ['other=1; theme=dark; another=2', 'dark'],
    ['broken; theme; theme = light ; other', 'light'],
    ['theme=; theme=second', ''],
    ['theme=first; theme=second', 'first'],
    ['theme=a+b==', 'a+b=='],
    ['theme=100%25%20caf%C3%A9%3B%3D', '100% café;='],
    ['theme=%2520', '%20'],
    ['theme=%E0%A4%A; theme=second', '%E0%A4%A'],
    ['theme=false', 'false'],
    ['theme=%7B%22enabled%22%3Atrue%7D', '{"enabled":true}'],
  ])('reads %s from a request or its headers', (input, expected) => {
    const request = new Request('https://example.com', { headers: { Cookie: input } })

    expect(theme.get(request)).toBe(expected)
    expect(theme.get(request.headers)).toBe(expected)
  })

  test.each(['constructor', '__proto__', 'toString'])('treats %s as an ordinary name', (name) => {
    const cookie = createCookie(name)

    expect(cookie.get(new Headers({ Cookie: 'other=one' }))).toBeUndefined()
    expect(cookie.get(new Headers({ Cookie: name + '=two' }))).toBe('two')
  })
})

describe('writing response cookies', () => {
  test('appends independent fields without changing existing headers', () => {
    const { headers } = new Response(null, { headers: { 'Set-Cookie': 'existing=1' } })

    createCookie('theme').set(headers, 'dark')
    createCookie('layout', { httpOnly: false }).set(headers, 'compact')

    expect(headers.getSetCookie()).toEqual([
      'existing=1',
      'theme=dark; Path=/; HttpOnly; SameSite=Lax',
      'layout=compact; Path=/; SameSite=Lax',
    ])
  })

  test.each(['', 'a+b==', '%2F', 'café 🍪', 'a; Path=/admin, b=2\r\nX-Injected: true'])(
    'round trips %j without adding attributes or headers',
    (value) => {
      const cookie = createCookie('data')
      const headers = new Headers()
      cookie.set(headers, value)

      const [pair, ...attributes] = headers.getSetCookie()[0]!.split('; ')
      expect(attributes).toEqual(['Path=/', 'HttpOnly', 'SameSite=Lax'])
      expect(headers.has('X-Injected')).toBe(false)
      expect(cookie.get(new Headers({ Cookie: pair! }))).toBe(value)
    },
  )

  test('overrides one write and clears the matching scope even with a persistent default', () => {
    const cookie = createCookie('theme', {
      maxAge: 3600,
      expires: new Date('2030-01-01T00:00:00Z'),
      domain: 'example.com',
      path: '/notes',
      secure: true,
      sameSite: 'strict',
    })
    const headers = new Headers()
    const scope = { path: '/reports', domain: 'reports.example.com' }

    cookie.set(headers, 'blue', { ...scope, maxAge: 10, httpOnly: false, sameSite: 'none' })
    cookie.clear(headers, scope)
    cookie.set(headers, 'dark')
    cookie.clear(headers)

    const expiration = 'Expires=Tue, 01 Jan 2030 00:00:00 GMT'
    const cleared = 'Expires=Thu, 01 Jan 1970 00:00:00 GMT'
    expect(headers.getSetCookie()).toEqual([
      `theme=blue; Max-Age=10; Domain=reports.example.com; Path=/reports; ${expiration}; Secure; SameSite=None`,
      `theme=; Max-Age=0; Domain=reports.example.com; Path=/reports; ${cleared}; HttpOnly; Secure; SameSite=Strict`,
      `theme=dark; Max-Age=3600; Domain=example.com; Path=/notes; ${expiration}; HttpOnly; Secure; SameSite=Strict`,
      `theme=; Max-Age=0; Domain=example.com; Path=/notes; ${cleared}; HttpOnly; Secure; SameSite=Strict`,
    ])
  })

  test.each(['', 'with space', 'a=b', 'a;b', 'a,b', 'a/b', 'a\r\nb', 'café'])('rejects name %j', (name) => {
    expect(() => createCookie(name)).toThrow(TypeError)
  })

  test.each([
    { domain: '' },
    { domain: 'example.com; Secure' },
    { domain: 'example.com\r\nX: x' },
    { path: 'relative' },
    { path: '/; Domain=other.com' },
    { path: '/\nX: x' },
    { maxAge: 1.5 },
    { maxAge: Infinity },
    { maxAge: Number.MAX_SAFE_INTEGER + 1 },
    { expires: new Date(NaN) },
    { sameSite: 'none' },
  ] as const)('rejects invalid defaults and overrides %j before appending', (options) => {
    const headers = new Headers()

    expect(() => createCookie('theme', options).set(headers, 'blue')).toThrow(TypeError)
    expect(() => createCookie('theme').set(headers, 'blue', options)).toThrow(TypeError)
    expect(headers.getSetCookie()).toEqual([])
  })

  test('rejects non-string and unencodable values and invalid option types from JavaScript', () => {
    const headers = new Headers()
    const cookie = createCookie('theme')

    // @ts-expect-error JavaScript can supply a non-string value.
    expect(() => cookie.set(headers, { dark: true })).toThrow(TypeError)
    expect(() => cookie.set(headers, '\ud800')).toThrow(URIError)

    for (const options of [{ secure: 'false' }, { httpOnly: 0 }, { sameSite: true }, { expires: 'tomorrow' }]) {
      // @ts-expect-error These options violate the public types.
      expect(() => cookie.set(headers, 'blue', options)).toThrow(TypeError)
    }
    expect(headers.getSetCookie()).toEqual([])
  })
})
