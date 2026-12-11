import type { MiddlewareContext } from '@reduxjs/waypoint'

import { documentAttributes } from '@reduxjs/waypoint'
import { expectTypeOf, test } from 'vitest'

test('document attributes accept scalar HTML, data and ARIA attributes', () => {
  function configure(context: MiddlewareContext) {
    context.set(documentAttributes, {
      html: { lang: 'ar', dir: 'rtl' },
      head: { id: 'head' },
      body: { className: 'page', 'data-count': 1, 'aria-busy': true },
    })
    // @ts-expect-error React owns the children of each document element.
    context.set(documentAttributes, { body: { children: 'content' } })
    // @ts-expect-error The document cannot replace its inner HTML.
    context.set(documentAttributes, { html: { dangerouslySetInnerHTML: { __html: '' } } })
    // @ts-expect-error DOM refs are local to their renderer.
    context.set(documentAttributes, { head: { ref: { current: null } } })
    const interactive = { id: 'body', onClick() {} }
    // @ts-expect-error Even an existing object cannot supply event handlers.
    context.set(documentAttributes, { body: interactive })
    // @ts-expect-error Data attributes carry scalar values.
    context.set(documentAttributes, { html: { 'data-settings': {} } })
    // @ts-expect-error Standard ARIA attributes keep their own types.
    context.set(documentAttributes, { body: { 'aria-live': 'sometimes' } })
  }

  expectTypeOf(configure).toBeFunction()
})
