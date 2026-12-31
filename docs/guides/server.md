---
title: Middleware
description: >-
  Run middleware for an entire application or a branch of routes, share context within a request,
  and report server errors.
---

Middleware runs on the server before Waypoint calls your loaders or actions. Use it to check a
request, share a value across loaders, or change the response on its way back to the browser.

For work that starts before the first request, use
[`startup`](./server-entry.md#start-background-work). If the server entry exports
[`fetch`](./server-entry.md#choose-which-requests-reach-waypoint), only requests it passes to
`waypoint(request)` reach this middleware.

To time requests, export an array named `middleware` from `middleware.server.ts` at the Vite root.

```ts title="middleware.server.ts"
import type { RequestMiddleware } from '@reduxjs/waypoint'

const timing: RequestMiddleware = async ({ request }, next) => {
  const start = performance.now()
  const response = await next()
  const elapsed = performance.now() - start

  response.headers.append('Server-Timing', 'app;dur=' + elapsed.toFixed(1))
  console.log(request.method, response.status, elapsed)
}

export const middleware: RequestMiddleware[] = [timing]
```

Look for `Server-Timing` in the response headers. `next()` resolves when the response is available.
On a streaming page the body may still be arriving, so this measures time to prepare the response.

## Run code for just one branch

Export `middleware` from a route module to run it only when the route matches. A layout's middleware
also applies to its children. Use `Route.Middleware` here to get decoded `params` and `search`. For
example, add this check to the route module for `reports/:year`.

```tsx title="report.tsx" route
export const middleware: Route.Middleware[] = [
  ({ params }) => {
    if (!params.year || !/^[0-9]{4}$/.test(params.year)) {
      return new Response('Expected a four-digit year', { status: 400 })
    }
  },
]
```

For `reports/:year`, visiting `/reports/current` stops here. Returning or throwing a Fetch
`Response` skips the remaining work. For `/reports/2026` the function returns nothing, so Waypoint
continues automatically. No explicit `next()` is needed for a check like this.

## What order does middleware run in?

1. Application middleware runs first, in array order, even for an unmatched URL. It receives
   `request` and `context`. Use `new URL(request.url)` if you need the path here.
2. After matching, route middleware runs from the outermost layout down to the leaf, in array order
   within each module. A repeated module file runs its middleware once per pass.
3. Waypoint makes context read-only and starts the requested work. For a page, the matched loaders
   start together. For an [API route](./api-routes.md), only its own loader runs. An action POST
   calls the targeted handler. An independent [component request](./components.md) runs the
   requested component loader.
4. Code after `await next()` runs in reverse order, finishing with the outermost middleware. Outer
   middleware can also modify a response returned early by an inner check.

Call `next()` at most once, before returning. If you don't return another response, Waypoint uses
the downstream one. Leave its body unread if you're passing it through. Similarly, leave the
incoming body for Waypoint, or read a clone. Application middleware can answer other HTTP methods
directly, in which case your endpoint owns its access and cross-origin checks.

The plugin also recognizes `middleware.server.js`. To choose another server module, pass
`waypoint({ middleware: './src/middleware.server.ts' })`.

## Share a value for one request

Create a typed key once, then import that same key wherever it's needed. The name helps identify
errors. Two keys with the same name are still different keys.

```ts title="locale.server.ts" group="locale"
import { createContextKey } from '@reduxjs/waypoint'

export const locale = createContextKey<'en' | 'fr'>('locale')
```

```ts title="middleware.server.ts" group="locale"
import { createCookie, type RequestMiddleware } from '@reduxjs/waypoint'
import { locale } from './locale.server'

const language = createCookie('language')

export const middleware: RequestMiddleware[] = [
  ({ request, context }) => {
    context.set(locale, language.get(request) === 'fr' ? 'fr' : 'en')
  },
]
```

A loader or action can read the value with `context.get`. Add this loader to the home route to
supply a greeting in `data.greeting`.

```tsx title="home.tsx" group="locale" route
import { locale } from './locale.server'

export function loader({ context }: Route.LoaderArgs) {
  return { greeting: context.get(locale) === 'fr' ? 'Bonjour' : 'Hello' }
}
```

Set the key before continuing. Reading an unset key throws. For optional values, include `null` in
the key's type and explicitly set it for requests without a value. Context stays on the server. Only
the greeting in this loader's result needs to reach the client.

Each request starts fresh, including a [revalidation](./revalidation.md) after an action. An invalid
native form submission is a special case. Inside the POST, Waypoint runs middleware again for a GET
of the same page, with fresh context, to display validation errors. It doesn't repeat the action.
Account for both passes when counting requests or renewing cookies.

## Report server errors

An unexpected middleware exception produces a 500 response that outer middleware can inspect. A
disconnect can reject `next()`. To receive the original server errors, add a `reportError` export to
the application middleware module.

```ts
import type { RequestErrorReporter } from '@reduxjs/waypoint'

export const reportError: RequestErrorReporter = (error, { request, phase, file, action }) => {
  console.error(request.method, phase, file, action, error)
}
```

Waypoint supplies the phase and, when available, the module filename and action name. Avoid logging
credentials or request bodies. Waypoint doesn't wait for an asynchronous reporter. If the reporter
itself fails, Waypoint logs both errors.

See [Authentication and Authorization](./authentication.md) for a route guard and
[Document Rendering](./document-rendering.md) for request-specific HTML settings.
