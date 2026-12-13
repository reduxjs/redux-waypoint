import { describe, expect, test } from 'vitest'

import { redirect } from '../../src'

describe('redirect()', () => {
  test('returns a native See Other response with no body', () => {
    const answer = redirect('/')

    expect(answer).toBeInstanceOf(Response)
    expect(answer.status).toBe(303)
    expect(answer.body).toBeNull()
    expect([...answer.headers]).toEqual([['location', '/']])
  })

  test.each([301, 302, 303, 307, 308] as const)('supports status %i', (status) => {
    const answer = redirect('/projects', { status })

    expect(answer.status).toBe(status)
    expect(answer.headers.get('Location')).toBe('/projects')
  })

  test.each([200, 300, 304, 305, 306, 309, 303.5, NaN, '303', null])('rejects status %s', (status) => {
    // @ts-expect-error JavaScript callers can pass values outside the redirect status union.
    expect(() => redirect('/projects', { status })).toThrow(RangeError)
  })

  test('interpolates named parameters and splats before replacing the query', () => {
    const answer = redirect('/projects/:id/files/*?old=1#title', {
      params: { id: 'a/b', '*': 'notes/one two/été' },
      search: { 'sort by': 'name & date', page: 2, draft: false },
    })

    expect(answer.headers.get('Location')).toBe(
      '/projects/a%2Fb/files/notes/one%20two/%C3%A9t%C3%A9?sort%20by=name%20%26%20date&page=2&draft=false#title',
    )
    expect(redirect('/files/*', { params: { '*': '' } }).headers.get('Location')).toBe('/files/')
    expect(redirect('/notes?old=1#title', { search: {} }).headers.get('Location')).toBe('/notes#title')
  })

  test('keeps concrete URLs and explicit delimiters, including template markers outside the path', () => {
    for (const path of ['/projects/42', '/time/12:30/a*b', '/notes?next=/:id#/*', '/?#', '/%2F%5C/%20?x=%23#%25']) {
      expect(redirect(path).headers.get('Location')).toBe(path)
    }

    expect(redirect('/notes/../café au lait#résumé').headers.get('Location')).toBe(
      '/caf%C3%A9%20au%20lait#r%C3%A9sum%C3%A9',
    )
  })

  test('keeps cookies separate and replaces every supplied Location without mutating the caller’s headers', () => {
    const cookies = ['session=one; HttpOnly', 'theme=dark; Expires=Wed, 21 Oct 2037 07:28:00 GMT']
    const headers = new Headers({ Location: '//elsewhere.test', 'X-Page': 'project' })
    for (const cookie of cookies) headers.append('Set-Cookie', cookie)

    const answer = redirect('/projects', { headers })

    expect(answer.headers.getSetCookie()).toEqual(cookies)
    expect(answer.headers.get('X-Page')).toBe('project')
    expect(answer.headers.get('Location')).toBe('/projects')
    expect(headers.get('Location')).toBe('//elsewhere.test')

    const pairs = redirect('/sign-in', {
      headers: [
        ['Set-Cookie', 'a=1'],
        ['location', '/wrong'],
        ['Set-Cookie', 'b=2'],
        ['LOCATION', 'https://elsewhere.test'],
      ],
    })

    expect(pairs.headers.getSetCookie()).toEqual(['a=1', 'b=2'])
    expect(pairs.headers.get('Location')).toBe('/sign-in')
  })

  test('checks templates and their parameter values when the destination is dynamic', () => {
    const project: string = '/projects/:id'
    const files: string = '/files/*'

    expect(() => redirect(project)).toThrow(/Missing parameter "id"/)
    expect(() => redirect(project, { params: { other: '42' } })).toThrow(/Missing parameter "id"/)
    expect(() => redirect(project, { params: { id: '' } })).toThrow(/non-empty string/)
    expect(() => redirect(project, { params: { id: '..' } })).toThrow(/dot segment/)
    // @ts-expect-error The native runtime still checks untyped parameters.
    expect(() => redirect(project, { params: { id: 42 } })).toThrow(/must be a string/)
    expect(() => redirect(files, { params: { '*': 'a/../b' } })).toThrow(/Invalid splat/)

    for (const path of ['/users/:bad-name', '/files/*/edit', '/users/:9id', '/bad%/:id']) {
      expect(() => redirect(path)).toThrow(/path|segment/i)
    }
  })

  test.each([
    '',
    '?tab=one',
    '#title',
    '.',
    './projects',
    '../projects',
    'projects',
    'https://example.com/projects',
    'http://elsewhere.test',
    'mailto:me@example.com',
    'javascript:alert(1)',
    '//elsewhere.test',
    '///elsewhere.test',
    '/\\elsewhere.test',
    '/one\\two',
    ' /projects',
    '/projects ',
    '/\t/elsewhere.test',
    '/projects\r\nLocation: //elsewhere.test',
    '/projects\u0000',
    '/projects\u007f',
    '/.//elsewhere.test',
    '/one/..//elsewhere.test',
    '/one/%2e%2E//elsewhere.test',
  ])('rejects a dynamic destination outside the internal path contract, %j', (path: string) => {
    expect(() => redirect(path)).toThrow(TypeError)
  })

  test('keeps slashes and backslashes in a parameter encoded within a single segment', () => {
    const answer = redirect('/:id', {
      params: { id: '//elsewhere.test\\p' },
      headers: { Location: '//elsewhere.test' },
    })

    expect(answer.headers.get('Location')).toBe('/%2F%2Felsewhere.test%5Cp')
    expect(() => redirect('/*', { params: { '*': '/elsewhere.test' } })).toThrow(/Invalid splat/)
  })
})
