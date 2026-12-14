---
title: Reading and writing cookies
sidebar:
  label: Cookies
  order: 4.5
---

Use `createCookie` from `@reduxjs/waypoint` to remember a reader's layout preference across requests.
Declare the cookie once and pass each request or response to its methods.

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
pair wins, even if its value is the empty string. Waypoint decodes percent escapes once, leaves
`+` alone and keeps the original value if decoding fails.

**Treat every cookie as untrusted input.** Here the application accepts just one value for the compact
layout. Waypoint never interprets a value as JSON, signs it or verifies it. If you serialize structured
data yourself, handle parsing errors and validate the result.

## Write and clear cookies

Pass mutable response headers to `set` or `clear`. Each call appends a separate `Set-Cookie` field.
A route loader can pass those headers to `response` alongside its data.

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

The [private notebook](../../examples/middleware/README.md) uses a random cookie value to look up a
user in an application-owned `Map`. Its middleware puts the user in request context. Anyone can choose
a demo user. Authentication, storage and expiration of server data belong to the application.

## Set cookies in actions and redirects

Waypoint's `redirect` returns a writable `Response`. Set cookies on it before returning or throwing it.
For an action that stays on the same page, you can return a native `Response` with cookies too.

```ts title="actions.ts" group="cookies"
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
      const answer = new Response(null, { status: 204 })
      preferences.clear(answer.headers)
      return answer
    },
  }),
}
```

Native `Response.redirect()` has immutable headers. For a redirect with cookies use `redirect()` or
construct a `Response` with a redirect status and a `Location` header. If an action returns ordinary
data, middleware can write to the outgoing response after `next()`. An action's `response()` helper
is reserved for validation issues with status 422 and takes no headers.

## Options and defaults

`createCookie(name, options?)` returns a `Cookie`. The name must be a nonempty HTTP token.
The optional `CookieOptions` object accepts these attributes.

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
