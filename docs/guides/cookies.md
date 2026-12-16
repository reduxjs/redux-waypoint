---
title: Reading and writing cookies
description: >-
  Use createCookie to read request cookies, set preferences, and clear cookies in Redux Waypoint
  responses.
sidebar:
  label: Cookies
---

Cookies let you carry small values, such as a layout preference, from one request to the next. Use
`createCookie` to declare how to read and write a named cookie.

## Read a request cookie

```ts title="preferences.server.ts" group="cookies"
import { createCookie } from '@reduxjs/waypoint'

export const preferences = createCookie('preferences', { maxAge: 60 * 60 * 24 * 30 })

export function readLayout(request: Request) {
  return preferences.get(request) === 'compact' ? 'compact' : 'comfortable'
}
```

`preferences.get(request.headers)` works too. The result is a string or `undefined` when the cookie
is missing. Names are case-sensitive. A pair without `=` is skipped. For duplicate names the first
pair wins, even if its value is the empty string. Waypoint decodes percent escapes once, leaves `+`
alone and keeps the original value if decoding fails.

**Treat every cookie as untrusted input.** Here the application accepts just one value for the
compact layout. Waypoint never interprets a value as JSON, signs it or verifies it. If you serialize
structured data yourself, handle parsing errors and validate the result.

## Write and clear cookies

Pass mutable response headers to `set` or `clear`. Each call appends a separate `Set-Cookie` field.
Add this loader to your settings route to pass those headers to `response` alongside the layout
preference.

```tsx title="settings.tsx" group="cookies"
import { createCookie, response, type LoaderArgs } from '@reduxjs/waypoint'

import { preferences, readLayout } from './preferences.server'

const oldLayout = createCookie('layout')

export function loader({ request }: LoaderArgs) {
  const layout = readLayout(request)
  const headers = new Headers({ 'Cache-Control': 'no-store' })

  preferences.set(headers, layout)
  oldLayout.clear(headers)

  return response({ layout }, { headers })
}
```

The browser applies both changes when it receives the response. The current request still has the
original values. Check the response in the browser's Network panel for two separate fields. An
`Expires` date contains a comma, so joining or splitting cookie fields on commas loses information.

To override the defaults for one write, pass options as the last argument. Clear a cookie with the
same path and domain used to set it. Waypoint writes an empty value, `Max-Age=0` and an expiration
date in the past.

```ts title="reports.server.ts" group="cookies"
import { preferences } from './preferences.server'

export function setCompactForReports(headers: Headers) {
  preferences.set(headers, 'compact', { path: '/reports', maxAge: 3600 })
}

export function resetReports(headers: Headers) {
  preferences.clear(headers, { path: '/reports' })
}
```

## Use request middleware

Read the cookie before `next()` to share a checked value through request context. After `next()`,
you can append cookies to the response that the route produced. This example removes an obsolete
preference on GET requests.

```ts title="middleware.server.ts" group="cookies"
import { createContextKey, type RequestMiddleware } from '@reduxjs/waypoint'

import { preferences, readLayout } from './preferences.server'

export const layout = createContextKey<'compact' | 'comfortable'>('layout')

const chooseLayout: RequestMiddleware = async ({ request, context }, next) => {
  context.set(layout, readLayout(request))

  const page = await next()
  page.headers.set('Cache-Control', 'no-store')
  if (request.method === 'GET' && preferences.get(request) === 'legacy') {
    preferences.clear(page.headers)
  }
}

export const middleware: RequestMiddleware[] = [chooseLayout]
```

Set request context before calling `next()`. Updating the response cookie won't change that value
for loaders that already ran. For [authentication](./authentication.md), use the cookie to look up a
session on the server. Your app owns session verification, storage, and expiration.

## Set cookies in actions and redirects

Waypoint's `redirect()` returns a `Response` with writable headers. Set or clear cookies on those
headers before returning or throwing the response. Native `Response.redirect()` has immutable
headers. Add these actions to a route with a client view.

```ts group="cookies"
import { action, redirect } from '@reduxjs/waypoint'

import { preferences } from './preferences.server'

export const actions = {
  compact: action({
    handler() {
      const home = redirect('/')
      preferences.set(home.headers, 'compact')
      return home
    },
  }),
  reset: action({
    handler() {
      const answer = redirect('/')
      preferences.clear(answer.headers)
      return answer
    },
  }),
}
```

If the caller needs a typed success result, return ordinary data from the action. Middleware can
still add cookies to the outgoing response headers after `await next()`.

A successful native `Response`, such as a `204`, can deliver cookies to the browser, but it cannot
supply a typed success result. After hydration, Waypoint still schedules revalidation and rejects
the action call. [`Form` and `useAction`](./actions.md#calling-an-action) report the submission as
`unanswered` even if the browser applied the cookie change.

In an action, `response()` is reserved for validation issues with status 422 and takes no headers.

## Options and defaults

`createCookie(name, options?)` returns a `Cookie`. The name must be a nonempty HTTP token. The
optional `CookieOptions` object accepts these attributes.

| Option     | Default | Meaning                                                                                            |
| ---------- | ------- | -------------------------------------------------------------------------------------------------- |
| `path`     | `'/'`   | URL path scope, starting with `/`.                                                                 |
| `domain`   | Omitted | Only the current host receives the cookie. Specify a domain to include its subdomains.             |
| `maxAge`   | Omitted | Lifetime in whole seconds. Takes precedence over `expires`.                                        |
| `expires`  | Omitted | Absolute expiration as a `Date`. Without either lifetime the cookie lasts for the browser session. |
| `httpOnly` | `true`  | Keeps the cookie out of page scripts.                                                              |
| `secure`   | `false` | Set to `true` for HTTPS deployments. Waypoint never infers this from the request.                  |
| `sameSite` | `'lax'` | Accepts `'lax'`, `'strict'` or `'none'`. Use `secure: true` with `'none'`.                         |

`set` accepts only strings and percent-encodes values as needed. Invalid names throw at declaration.
Invalid attributes or values that cannot be encoded throw before a header is appended. Both writes
return `void`. The options for `clear` exclude `maxAge` and `expires`.
