---
title: '10. Authentication and Sessions'
sidebar:
  order: 10
---

Our cart already remembers a visitor. Now we'll give that visitor a private account page.
We'll use a sample customer named Robin. You never need to supply a password.

## What you'll learn

- Follow a cookie through application middleware into request context.
- Protect a route before its loaders or actions run.
- Change the session and redirect after signing in or out.

Continue from `reusable-components` or run `node checkpoints/create.ts reusable-components accounts`
and open `.work/accounts`. Stop Vite. The changed files for this chapter are in
[authentication-and-sessions](../../examples/storefront/checkpoints/authentication-and-sessions/).

## Follow the cookie

Remember the helper we installed with the cart? Open `middleware.server.ts`. Its first entry,
`openSession`, runs for every application request. Replace `session.server.ts` with the supplied
version from this chapter. Here's the part to look at first.

```ts title="session.server.ts" checkpoint="authentication-and-sessions"
export const openSession: RequestMiddleware = async ({ request, context }, next) => {
  const cookie = request.headers.get('Cookie')?.match(/(?:^|; *)outfitters=([^;]+)/)?.[1]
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
    const secure = new URL(request.url).protocol === 'https:' ? '; Secure' : ''
    result.headers.append('Set-Cookie', 'outfitters=' + id + '; Path=/; HttpOnly; SameSite=Lax' + secure)
  }
  return result
}
```

The cookie contains a random ID. The server looks it up, creates an empty cart for an unknown
visitor, and puts the session in `context`. The context lasts one request. The map behind the
cookie lasts across requests. We import the same `shopper` key everywhere because keys match
by identity.

`await next()` lets the matched routes run. On the way back we prevent caching personalized
responses and set a fresh ID for a new session or a change in identity. `HttpOnly` keeps the
cookie out of page scripts. `SameSite=Lax` limits cross-site sends, and we use `Secure` over
HTTPS. Use HTTPS in production.

## Sign in without credentials

Add the following children in `routes.ts`.

```ts title="routes.ts" checkpoint="authentication-and-sessions"
route('sign-in', './routes/sign-in.tsx'),
route('account', './routes/account.tsx'),
```

Create `routes/sign-in.tsx`. `Form` connects the submit button to an action. We'll work with
fields in the next chapter.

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

`signIn` creates a fresh demo identity on the server and keeps the cart. Two visitors named
Robin have different IDs. This is a demonstration of the sign-in flow. We haven't proved anyone's
identity. A real authentication system would
verify the person before putting a customer in the session.

## Protect the account route

Authentication tells us who the visitor is. Authorization determines what they're allowed to
do. For the account page, we want to redirect signed-out visitors before the loader runs.
Look at the last function in `session.server.ts`.

```ts title="session.server.ts" checkpoint="authentication-and-sessions"
export const requireCustomer: RequestMiddleware = ({ context }) => {
  const customer = context.get(shopper).customer
  if (!customer) return redirect('/sign-in')
  context.set(signedIn, customer)
}
```

Create `routes/account.tsx`. Its `middleware` array runs after the application middleware
and before the account loader or action. That makes it safe to read `signedIn` here.

```tsx title="routes/account.tsx" checkpoint="authentication-and-sessions"
import { action, Form, Link, type LoaderArgs, redirect, type RouteProps } from '@reduxjs/waypoint'

import { requireCustomer, shopper, signedIn, signOut } from '../session.server'

type Module = typeof import('./account')

export const middleware = [requireCustomer]

export function loader({ context }: LoaderArgs<Module>) {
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

Finally, change the loader in `routes/layout.tsx`.

```tsx title="routes/layout.tsx" checkpoint="authentication-and-sessions"
export function loader({ context }: LoaderArgs<Module>) {
  const session = context.get(shopper)
  return { count: countItems(session.cart), name: session.customer?.name ?? null }
}
```

Replace the navigation block in that same file, keeping the wordmark above it.

```tsx title="routes/layout.tsx" checkpoint="authentication-and-sessions"
<nav aria-label="Main">
  <Link to="/">Home</Link>
  <Link to="/products">Catalog</Link>
  <Link to="/cart">Cart ({data.count})</Link>
  {data.name ? <Link to="/account">{data.name}’s account</Link> : <Link to="/sign-in">Sign in</Link>}
</nav>
```

## Test account access before and after sign-in

Run `pnpm dev` and add a pack to your cart. Try opening `/account` a few different ways.

1. While signed out, type `/account` in the address bar. You should land at `/sign-in`.
2. Click **Continue as Robin**. You should see the account page with the same cart count.
3. Open `/account` in a private window. That window has its own session, so it should still
   take you to `/sign-in`.
4. Sign out in the original window and open `/account` again. You should be back at sign-in.

The links help the visitor find their way. Middleware enforces access even when someone skips
the links. Signing out ends this demo identity and clears the cart. Restarting the process loses
all sessions. A real store needs verified accounts, expiring sessions and shared durable storage.

Compare with `node checkpoints/create.ts authentication-and-sessions check-ten`.

Continue to [11. Forms and Validation](./forms-and-validation.md).
