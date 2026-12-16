---
title: Document Rendering
description: >-
  Choose between streamed and complete HTML in Redux Waypoint. Set document attributes and a nonce
  for scripts in the response.
---

Waypoint streams HTML by default. Ready content can appear early, and scripts put later content in
place. If visitors need to see the whole page without JavaScript, ask Waypoint to wait and send the
finished HTML.

## Request complete HTML

Add this `middleware` export to an existing route module to request complete HTML for that page and
its children.

```tsx title="print.tsx"
import { documentRendering, type RequestMiddleware } from '@reduxjs/waypoint'

export const middleware: RequestMiddleware[] = [
  ({ context }) => {
    context.set(documentRendering, 'complete')
  },
]
```

Put the same export in `middleware.server.ts` to apply it throughout the app. A later middleware can
switch back to `'streaming'`. Set the value before calling `next()`.

- Complete rendering delays the first byte and `await next()` until the content is ready. A
  [deferred field](./streaming.md) that never settles can hold the request open.
- The resulting HTML still hydrates when JavaScript is available. One React exception involves
  eagerly loaded images inside `ViewTransition`. React can still need a script to move content into
  place there.
- The page answering an invalid native form submission starts in complete mode. Client navigation,
  revalidation, action calls, and HEAD requests ignore the rendering setting.

## Set language and other document attributes

Waypoint renders the document shell. Supply attributes for `html`, `head`, or `body` through
`documentAttributes`. For example, use a checked language preference to set the text direction.

```ts title="middleware.server.ts"
import { createCookie, documentAttributes, type RequestMiddleware } from '@reduxjs/waypoint'

const language = createCookie('language')

export const middleware: RequestMiddleware[] = [
  ({ request, context }) => {
    const arabic = language.get(request) === 'ar'
    context.set(documentAttributes, {
      html: { lang: arabic ? 'ar' : 'en', dir: arabic ? 'rtl' : 'ltr' },
      body: { className: 'app', 'data-layout': 'wide' },
    })
  },
]
```

Use scalar HTML, `aria-`, or `data-` attributes. Waypoint keeps them for the lifetime of the
hydrated document. Client navigation doesn't replace them. For per-page metadata like the title,
render a `<title>` in the route component.

## Supply a script nonce

If your Content Security Policy uses nonces, provide the same fresh value to Waypoint and the
response header. This Node.js middleware shows the script directive alone. Adapt it to your
application's full policy.

```ts title="middleware.server.ts"
import { documentNonce, type RequestMiddleware } from '@reduxjs/waypoint'
import { randomBytes } from 'node:crypto'

const scripts: RequestMiddleware = async ({ context }, next) => {
  const nonce = context.get(documentNonce) ?? randomBytes(18).toString('base64')
  context.set(documentNonce, nonce)

  const page = await next()
  if (page.headers.get('Content-Type')?.startsWith('text/html')) {
    page.headers.set('Content-Security-Policy', "script-src 'nonce-" + nonce + "' 'strict-dynamic'")
  }
}

export const middleware: RequestMiddleware[] = [scripts]
```

Generate a new nonce per document. The internal GET that renders an invalid native POST inherits the
POST's nonce. Reusing that value in the second pass keeps the header and scripts in agreement.
Setting the context key alone doesn't write the policy header.
