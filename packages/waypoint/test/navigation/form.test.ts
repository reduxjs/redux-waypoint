import type { ActionResult } from '../../src'

import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, test, vi } from 'vitest'

import { Form } from '../../src'
import { registerFormTarget } from '../../src/navigation/form'

const identity = '0123456789abcdef0123456789abcdef:rename'

/** A route action as a route view receives it. Server rendering never calls it. */
function routeAction(submission?: Parameters<typeof registerFormTarget>[1]['submission']) {
  const rename = async (_input: { name: string }): Promise<ActionResult<{ name: string }>> => {
    throw new Error('Server rendering doesn’t submit forms.')
  }
  registerFormTarget(rename, { url: '/projects/alpha?tab=settings', identity, preserve: ['name'], submission })

  return rename
}

// React DOM's server renderer writes these attributes and the hidden field from the Form's `$$FORM_ACTION`. The hook
// isn't a documented API, so this test checks it against the React DOM version Waypoint supports.
test('a Form’s HTML posts URL-encoded fields to the page and names the action in an empty hidden field', () => {
  const html = renderToStaticMarkup(
    createElement(
      Form,
      { action: routeAction(), id: 'rename', className: 'inline' },
      createElement('input', { name: 'name' }),
    ),
  )

  expect(html).toBe(
    '<form id="rename" class="inline" action="/projects/alpha?tab=settings" encType="application/x-www-form-urlencoded" method="POST">' +
      `<input type="hidden" name="$waypoint-action:${identity}"/>` +
      '<input name="name"/></form>',
  )
})

test('a Form renders its contents from the answer to the native submission that rendered the page', () => {
  const onResult = vi.fn()
  const action = routeAction({
    status: 'invalid',
    issues: [{ message: 'Enter a name.', path: ['name'] }],
    values: { name: '  ' },
  })

  const html = renderToStaticMarkup(
    createElement(Form, {
      action,
      onResult,
      children: (result) =>
        result?.status === 'invalid'
          ? [
              createElement('input', { key: 'name', name: 'name', defaultValue: String(result.values.name) }),
              createElement('p', { key: 'issues' }, result.issues[0]!.message),
            ]
          : null,
    }),
  )

  expect(onResult).not.toHaveBeenCalled()
  expect(html).toContain('<input name="name" value="  "/><p>Enter a name.</p>')
})

test('a Form with no earlier answer renders its contents from null', () => {
  const html = renderToStaticMarkup(
    createElement(Form, { action: routeAction(), children: (result) => `Last answer: ${result?.status ?? 'none'}` }),
  )

  expect(html).toContain('Last answer: none')
})

test('a Form only submits a route action', () => {
  const unregistered = async (_input: { name: string }): Promise<ActionResult<void>> => ({
    status: 'success',
    data: undefined,
  })

  expect(() => renderToStaticMarkup(createElement(Form, { action: unregistered }))).toThrow(
    'A Form submits an action from its route component’s actions prop.',
  )
})
