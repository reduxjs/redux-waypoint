import { expect, test } from 'vitest'

import { copyDocumentAttributes } from '../../src/document-attributes'

test.each([
  { children: 'replace shell' },
  { onClick: 'run()' },
  { ref: 'body' },
  { dangerouslySetInnerHTML: { __html: '' } },
  { 'data-value': { nested: true } },
])('rejects unsupported shell props from untyped middleware', (props) => {
  // @ts-expect-error JavaScript middleware can pass props outside the supported attribute types.
  expect(() => copyDocumentAttributes({ body: props })).toThrow(/document attribute/i)
})
