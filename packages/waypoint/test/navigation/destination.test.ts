import { expect, test } from 'vitest'

import { destinationHref } from '../../src/navigation/destination'

const layout = { pathname: '/teams/a%2Fb/projects/42', search: '?page=2', bases: ['/teams/a%2Fb'] }
const project = { ...layout, bases: [...layout.bases, layout.pathname] }

test('a persistent layout and its leaf resolve paths from their own matched route', () => {
  expect(destinationHref('./edit', {}, project)).toBe('/teams/a%2Fb/projects/42/edit')
  expect(destinationHref('edit', {}, layout)).toBe('/teams/a%2Fb/edit')
  expect(destinationHref('../', {}, project)).toBe('/teams/a%2Fb')
  expect(destinationHref('../../about', {}, project)).toBe('/about')

  expect(destinationHref('?tab=activity', {}, layout)).toBe('/teams/a%2Fb/projects/42?tab=activity')
  expect(destinationHref('#settings', {}, layout)).toBe('/teams/a%2Fb/projects/42?page=2#settings')
})

test('typed paths use ordinary Waypoint interpolation and preserve distinct URL parts', () => {
  expect(
    destinationHref('/café/:id/*#title', { params: { id: 'a/b', '*': 'a b/c' }, search: { 'sort by': '日' } }),
  ).toBe('/caf%C3%A9/a%2Fb/a%20b/c?sort%20by=%E6%97%A5#title')
  expect(destinationHref('/static%2Fpart/?x=1#title', {})).toBe('/static%2Fpart/?x=1#title')

  expect(destinationHref('mailto:hello@example.org', {})).toBe('mailto:hello@example.org')
  expect(destinationHref('//example.org/path', {})).toBe('//example.org/path')

  expect(() => destinationHref('/people/:id', {})).toThrow(/Missing parameter/)
  expect(() => destinationHref('javascript:void(0)', {})).toThrow(/Unsupported/)
})

test('concrete destinations keep their spelling even when a dynamic caller passes params', () => {
  const to = '/tags/a b/%7e/café?from=/:id#/*'
  expect(destinationHref(to, {})).toBe(to)
  expect(destinationHref(to, { params: {} })).toBe(to)
  expect(destinationHref(to, { params: { id: 'unused' }, search: { q: 'a b' } })).toBe('/tags/a b/%7e/café?q=a%20b#/*')

  expect(destinationHref('../a b', { params: {} }, project)).toBe('/teams/a%2Fb/a b')
  expect(destinationHref('https://example.org/:id#top', { params: { id: 'local' } })).toBe(
    'https://example.org/:id#top',
  )
})
