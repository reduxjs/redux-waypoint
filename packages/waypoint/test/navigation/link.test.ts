import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test } from 'vitest'

import { Link } from '../../src'

test('a Link keeps its destination, text and ordinary anchor attributes in HTML', () => {
  const html = renderToStaticMarkup(
    createElement(
      Link,
      { to: '/projects/42?view=notes', target: '_blank', rel: 'external', scroll: false },
      'Read notes',
    ),
  )

  expect(html).toContain('href="/projects/42?view=notes"')
  expect(html).toContain('target="_blank"')
  expect(html).toContain('rel="external"')
  expect(html).not.toContain('scroll=')
  expect(html).toContain('>Read notes</a>')
})

test('a Link given runtime params renders a concrete href verbatim and interpolates a template', () => {
  function renderLink(to: string) {
    return renderToStaticMarkup(createElement(Link, { to, params: { id: 'a/b' } }, 'Tag'))
  }

  expect(renderLink('/tags/a b/%7e#tag')).toContain('href="/tags/a b/%7e#tag"')
  expect(renderLink('/tags/a b/:id#tag')).toContain('href="/tags/a%20b/a%2Fb#tag"')
})
