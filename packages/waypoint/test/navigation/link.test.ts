import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'

import { Link } from '../../src'

test('a Link keeps its destination, text and ordinary anchor attributes in HTML', () => {
  const html = renderToStaticMarkup(
    createElement(Link, { to: '/projects/42?view=notes', target: '_blank', rel: 'external' }, 'Read notes'),
  )

  expect(html).toContain('href="/projects/42?view=notes"')
  expect(html).toContain('target="_blank"')
  expect(html).toContain('rel="external"')
  expect(html).toContain('>Read notes</a>')
})
