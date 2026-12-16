---
title: Testing
description: >-
  Test application logic, request a built Redux Waypoint page, inspect redirects, and decide which
  interactions need a browser test.
---

Test application logic with ordinary unit tests. To check how middleware, loaders, and React work
together, build the app and make requests against it. These examples use Node's built-in test runner
from the root of an ESM Waypoint app.

## Test a decision without rendering

Pull calculations such as parsing page numbers out of a loader. A small function can be tested
without constructing a request context or Redux store.

```ts title="page-number.server.ts" group="page"
export function pageNumber(value: string | readonly string[] | undefined) {
  const page = typeof value === 'string' ? Number(value) : 1
  return Number.isSafeInteger(page) && page > 0 ? page : 1
}
```

```ts title="page-number.test.server.ts" group="page"
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pageNumber } from './page-number.server'

test('accepts one positive page number', () => {
  assert.equal(pageNumber('3'), 3)
  assert.equal(pageNumber(['2', '3']), 1)
  assert.equal(pageNumber('0'), 1)
  assert.equal(pageNumber(undefined), 1)
})
```

Use `tsx` to resolve the same extensionless imports you use with Vite.

```sh
pnpm add -D tsx
node --import tsx --test page-number.test.server.ts
```

## Request a built page

Install the standalone server if you haven't already. This test assumes the home page renders a
heading and a missing URL returns HTTP 404. Choose assertions specific to your own routes.

```sh
pnpm add @reduxjs/waypoint-server
pnpm exec vite build
node --test pages.test.server.ts
```

```ts title="pages.test.server.ts"
import { createWaypointServer } from '@reduxjs/waypoint-server'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'

test('serves the home page and reports missing pages', async (t) => {
  const server = await createWaypointServer()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => {
    server.close()
  })

  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const origin = 'http://127.0.0.1:' + address.port

  const page = await fetch(origin + '/')
  assert.equal(page.status, 200)
  assert.match(page.headers.get('content-type') ?? '', /text\/html/)
  assert.match(await page.text(), /<h1[ >]/)

  const missing = await fetch(origin + '/missing-page', { method: 'HEAD' })
  assert.equal(missing.status, 404)
})
```

Port `0` lets the operating system choose an available port. Reading `page.text()` waits for the
stream to finish. HEAD checks the status chosen by loaders without rendering the body. Rebuild
before running the test when you change app code.

## Check redirects before following them

By default `fetch` follows redirects. Set `redirect: 'manual'` to inspect what the original request
returned. For a page protected by a sign-in redirect, call this helper with the test server's
origin.

```ts title="access.server.ts"
import assert from 'node:assert/strict'

export async function checkPrivatePage(origin: string) {
  const reply = await fetch(origin + '/account', { redirect: 'manual' })
  assert.equal(reply.status, 303)
  assert.equal(reply.headers.get('location'), '/sign-in')
}
```

## What needs a browser?

A successful HTML response doesn't tell you whether React hydrated. Run the
[built app](./deployment.md) in a browser and exercise the interactions that depend on it.

- Follow a `Link` between sibling pages. Check that an open menu in the shared layout stays open.
- Reveal a [managed component](./components.md). Check that it loads while the URL stays put.
- Submit an invalid [form](./forms-and-validation.md) with JavaScript enabled and disabled. Check
  both the field message and the value the user entered.
