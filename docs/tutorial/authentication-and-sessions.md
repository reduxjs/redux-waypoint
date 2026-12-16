---
title: '10. Authentication and Sessions'
description: >-
  Follow a shopping cart cookie, sign in as a sample customer, and protect the account page with
  Redux Waypoint middleware.
sidebar:
  order: 10
---

Try opening the store in two tabs. Open the cart in one, add a pack from a product page in the
other, then refresh the cart. There's your pack. Now open the cart in a private window. Where did
the pack go?

We've been relying on the server to recognize a returning shopper since Chapter 6. Let's follow a
request through the code that makes that work. Then we'll use what we learn to give each shopper an
account page and decide who can open it.

Continue with your copy from Chapter 9, or run
`node checkpoints/create.ts reusable-components accounts` at the project root and open
`.work/accounts`. Run `pnpm dev` if you'd like to try the experiment above.

## Follow the cookie

In your browser's developer tools, find the cookies for the storefront under Application or Storage.
You should see one named `outfitters`. Its value looks like a random string. How can the server tell
which products are in your cart from that?

Open `session.server.ts`. These lines were already in the starter.

```ts title="session.server.ts" checkpoint="authentication-and-sessions"
const sessionId = createCookie('outfitters')
const sessions = new Map<string, Session>()
```

`createCookie` gives us a way to read and write a named cookie. We chose to put just an ID in it.
The ID is a key into `sessions`, where the server keeps the cart and, soon, the customer. The two
tabs send the same cookie. A private window has its own cookies, so the server gives it a different
cart.

Here's where those pieces come together. Remember adding `openSession` to the middleware in Chapter
6? Find it near the bottom of the same file.

<!-- oxfmt-ignore -->
```ts title="session.server.ts" checkpoint="authentication-and-sessions"
export const openSession: RequestMiddleware = async ({ request, context }, next) => {
  const cookie = sessionId.get(request)
  const existing = cookie ? sessions.get(cookie) : undefined
  const session: Session = existing ?? { cart: new Map() }
  const before = session.customer
  context.set(shopper, session)

  const result = await next()
  result.headers.set('Cache-Control', 'private, no-store')

  // Retire the old cookie when the visitor signs in or out.
  if (!existing || before !== session.customer) {
    if (cookie) sessions.delete(cookie)

    const id = randomUUID()
    sessions.set(id, session)
    sessionId.set(result.headers, id, { secure: new URL(request.url).protocol === 'https:' })
  }
  return result
}
```

Read this function in two parts, with `await next()` in the middle.

1. On the way in, `sessionId.get(request)` reads the cookie. If the server doesn't recognize it, we
   start with an empty cart. We put the session in the request's `context` under the `shopper` key,
   then let Waypoint run the rest of the middleware and the matched routes.
2. On the way out, we have a response. We tell caches to skip storing this shopper's page. If we
   started a session or the customer changed, we retire the old ID and write a new one to the
   response with `sessionId.set`. The browser will send that ID on its next request.

The context lasts for one request. The session can live through many of them. That's why we can
change the ID at sign-in and keep the cart that the shopper was using all along. We import the same
`shopper` key wherever we need it because context keys are matched by identity.

> The cookie defaults to `Path=/`, `HttpOnly` and `SameSite=Lax`. It works across the store, page
> scripts can't read it, and the browser limits when it sends it across sites. We set `Secure` for
> HTTPS requests so we can also run the demo over local HTTP. Treat the ID as private. Anyone who
> has a copy can use that session.

## Sign in as a sample customer

We could spend an entire tutorial on verifying someone's identity. We'll use the starter's `signIn`
function to skip that part. It creates a demo customer named Robin on the server. Two shoppers may
see the same name, but they get different customer IDs.

Stop the dev server while we add the new routes. Create `routes/sign-in.tsx`.

<!-- oxfmt-ignore -->
```tsx title="routes/sign-in.tsx" checkpoint="authentication-and-sessions"
import { action, Form, redirect, type RouteProps } from '@reduxjs/waypoint'

import { shopper, signIn } from '../session.server'

type Module = typeof import('./sign-in')

export const actions = {
  enter: action({
    handler(_input: undefined, { context }) {
      signIn(context.get(shopper))
      return redirect('/account')
    },
  }),
}

export default function SignIn({ actions }: RouteProps<Module>) {
  return (
    <main className="page narrow">
      <title>Sign in | Waypoint Outfitters</title>
      <h1>Try a demo account</h1>
      <p>
        Each browser gets its own Robin. No password or personal details needed. Signing out clears your cart and ends
        the demo.
      </p>
      <Form action={actions.enter}>
        <button>Continue as Robin</button>
      </Form>
    </main>
  )
}
```

When we used `Form` for search, we asked the browser to visit a URL with a new query string. Signing
in changes the session, so here we give `Form` an action. Clicking **Continue as Robin** submits a
POST. We don't need any fields to choose the sample customer, which is why the handler's input is
`undefined`.

After updating the session, the action returns a `redirect`. When Waypoint loads `/account`, the
browser will already have the new cookie.

## Protect the account route

What if someone types `/account` into the address bar without signing in? We could check the session
in the account loader, but we'll also need to check it when someone submits an action on that page.
And pretty soon we'll want the same rule at checkout.

This is a good use for another layout. In `routes.ts`, add these entries after the cart inside the
storefront layout.

```ts title="routes.ts" checkpoint="authentication-and-sessions"
route('sign-in', './routes/sign-in.tsx'),
layout('./routes/customer.tsx', [route('account', './routes/account.tsx')]),
```

The sign-in page stays public. Anything we put inside the new layout will share its middleware. Like
the layout we used for the header, it adds nothing to the URL.

Create `routes/customer.tsx`.

```tsx title="routes/customer.tsx" checkpoint="authentication-and-sessions"
import { redirect, type RequestMiddleware, type RouteProps } from '@reduxjs/waypoint'

import { shopper, signedIn } from '../session.server'

type Module = typeof import('./customer')

const requireCustomer: RequestMiddleware = ({ context }) => {
  const customer = context.get(shopper).customer
  if (!customer) return redirect('/sign-in')

  context.set(signedIn, customer)
}

export const middleware = [requireCustomer]

export default function CustomerLayout({ children }: RouteProps<Module>) {
  return children
}
```

Why does the component just return `children`? We already have the header we want. What we need to
share this time is the access check. When a request matches `/account`, `openSession` runs first. If
`requireCustomer` returns a redirect, Waypoint stops there. Otherwise it puts the customer in
context and lets the request continue.

**Authentication** establishes who a visitor is. That's the part we're simulating with Robin.
**Authorization** decides what that person can do. Here we require a signed-in customer. Later we'll
also check which orders that customer is allowed to see.

Create `routes/account.tsx`. Notice how the loader can rely on `signedIn`. Even if somebody submits
the sign-out form directly, the same middleware runs before `leave`.

```tsx title="routes/account.tsx" checkpoint="authentication-and-sessions"
import { action, Form, Link, type LoaderArgs, redirect, type RouteProps } from '@reduxjs/waypoint'

import { shopper, signedIn, signOut } from '../session.server'

type Module = typeof import('./account')

export function loader({ context }: LoaderArgs) {
  const customer = context.get(signedIn)
  return { name: customer.name }
}

export const actions = {
  leave: action({
    handler(_input: undefined, { context }) {
      signOut(context.get(shopper))
      return redirect('/')
    },
  }),
}

export default function Account({ data, actions }: RouteProps<Module>) {
  return (
    <main className="page narrow">
      <title>Account | Waypoint Outfitters</title>
      <h1>Welcome, {data.name}</h1>
      <p>Demo account for this session only.</p>
      <h2>Your orders</h2>
      <p>No orders yet.</p>
      <div className="actions">
        <Link to="/cart">View cart</Link>
        <Form action={actions.leave}>
          <button>Sign out</button>
        </Form>
      </div>
    </main>
  )
}
```

## Show the account in the header

We'd like Robin to be able to reach this page from anywhere in the store. The header also appears on
public pages, where the customer might be signed out. Can you see why the layout loader should read
`shopper` here instead of `signedIn`?

In `routes/layout.tsx`, replace the loader with this one.

```tsx title="routes/layout.tsx" checkpoint="authentication-and-sessions"
export function loader({ context }: LoaderArgs) {
  const session = context.get(shopper)
  return { count: countItems(session.cart), name: session.customer?.name ?? null }
}
```

Replace the `nav` in that file, keeping the wordmark above it.

<!-- oxfmt-ignore -->
```tsx title="routes/layout.tsx" checkpoint="authentication-and-sessions"
<nav aria-label="Main">
  <Link to="/">Home</Link>
  <Link to="/products">Catalog</Link>
  <Link to="/cart">Cart ({data.count})</Link>
  {data.name ? <Link to="/account">{data.name}’s account</Link> : <Link to="/sign-in">Sign in</Link>}
</nav>
```

## Test account access before and after sign-in

Run `pnpm dev` again and add a pack to your cart. While you're signed out, type `/account` in the
address bar. You should end up at `/sign-in`.

With the cookie visible in developer tools, click **Continue as Robin**. Look at the ID again. It
changed, and yet the header on the account page still says **Cart (1)**. Now sign out. That ends
this demo identity and clears the cart. Try the account URL again to check that the middleware still
protects it.

If you restart the server you'll lose every session. A real store would verify the customer's
identity and keep expiring sessions in storage that all its servers can use. For this project we can
already follow a request from the cookie to the account page and see where the server enforces
access.

To compare your work, run `node checkpoints/create.ts authentication-and-sessions check-ten` at the
project root.

We're ready to let Robin check out. We'll start by asking for a shipping address in
[11. Forms and Validation](./forms-and-validation.md).
