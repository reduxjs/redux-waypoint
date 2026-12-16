---
title: Authentication and Authorization
description: >-
  Identify the current user in request middleware and check permissions before running route loaders
  and server actions in Redux Waypoint.
---

Use application middleware to find out who's making a request. Use route middleware to decide
whether that person can visit a page or call its actions. Your identity provider or session store
verifies credentials and decides when a session expires.

## Look up the session once per request

Suppose `verifySession` accepts an opaque session ID and returns a verified user or `null` for an
invalid or expired session. Store the result in [request context](./server.md), including `null` for
a visitor.

<!-- typecheck
```ts group="session" title="identity.server.ts"
export declare function verifySession(id: string): Promise<{ id: string } | null>
export declare function canRead(user: string, report: string): Promise<boolean>
export declare function readReport(id: string): Promise<{ title: string }>
```
-->

```ts title="session.server.ts" group="session"
import { createContextKey, createCookie } from '@reduxjs/waypoint'

export const session = createCookie('session', { secure: true })
export const viewer = createContextKey<{ id: string } | null>('viewer')
```

```ts title="middleware.server.ts" group="session"
import type { RequestMiddleware } from '@reduxjs/waypoint'
import { verifySession } from './identity.server'
import { session, viewer } from './session.server'

export const middleware: RequestMiddleware[] = [
  async ({ request, context }) => {
    const id = session.get(request)
    context.set(viewer, id ? await verifySession(id) : null)
  },
]
```

The [cookie](./cookies.md) carries an identifier. Treat it as untrusted until verified. This example
assumes HTTPS. Keep credentials and session records out of loader results and Redux state.

## Require sign-in for a group of routes

Put the check on a layout around the private pages. Leave the sign-in page outside that branch so a
visitor can reach it.

```ts title="routes.ts"
import { defineRoutes, layout, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  route('sign-in', './sign-in.tsx'),
  layout('./private.tsx', [route('reports/:id', './report.tsx')]),
])
```

```tsx title="private.tsx" group="session"
import { redirect, type RequestMiddleware, type RouteProps } from '@reduxjs/waypoint'
import { viewer } from './session.server'

export const middleware: RequestMiddleware[] = [
  async ({ context }, next) => {
    if (!context.get(viewer)) return redirect('/sign-in')

    const page = await next()
    page.headers.set('Cache-Control', 'no-store')
  },
]

export default function Private({ children }: RouteProps<typeof import('./private')>) {
  return <main>{children}</main>
}
```

Check access **before** `next()`. Matched loaders start together. A redirect from a parent loader
could come after a child has already requested private data. Hiding `children` in the layout
wouldn't prevent those requests either.

## Check access to an individual record

Being signed in doesn't grant access to every report. Check the requested ID and the permission
required for the operation. Here `canRead` asks your authorization service before the lookup.

```tsx title="report.tsx" group="session"
import {
  createContextKey,
  type LoaderArgs,
  type RequestMiddleware,
  type RouteProps,
} from '@reduxjs/waypoint'
import { canRead, readReport } from './identity.server'
import { viewer } from './session.server'

type Module = typeof import('./report')

const reportId = createContextKey<string>('authorized report')

export const middleware: RequestMiddleware<Module>[] = [
  async ({ params, context }) => {
    const user = context.get(viewer)
    if (!user || !params.id || !(await canRead(user.id, params.id))) {
      return new Response('Forbidden', { status: 403 })
    }

    context.set(reportId, params.id)
  },
]

export async function loader({ context }: LoaderArgs) {
  return { report: await readReport(context.get(reportId)) }
}

export default function ReportPage({ data }: RouteProps<Module>) {
  return <h1>{data.report.title}</h1>
}
```

The guard also runs on action POSTs. Check write permission for the specific target in the
[action handler](./actions.md) before changing it. A submitted ID could differ from the one in the
URL. Prefer the authorized ID from context when they should be the same.

A [managed component](./components.md) can be requested independently at a URL chosen by the
browser. Check access to the component's own inputs in its loader. For example, use the
application's `viewer` key and verify the supplied report ID there too.

```tsx title="components/Report.tsx" group="session"
import type { ComponentLoaderArgs, ComponentProps } from '@reduxjs/waypoint'
import { canRead, readReport } from '../identity.server'
import { viewer } from '../session.server'

type Inputs = { id: string }
type Module = typeof import('./Report')

export async function loader({ props, context }: ComponentLoaderArgs<Inputs>) {
  const user = context.get(viewer)
  if (!user || typeof props.id !== 'string' || !(await canRead(user.id, props.id))) {
    throw new Error('Report unavailable')
  }

  return { report: await readReport(props.id) }
}

export default function Report({ data }: ComponentProps<Module, Inputs>) {
  return <h2>{data.report.title}</h2>
}
```

A component loader can fail locally. Put page redirects and HTTP status decisions in middleware or a
route loader.
