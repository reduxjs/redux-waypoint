---
title: '11. Forms and Validation'
sidebar:
  order: 11
---

The shopper has a cart and an account. Where should we send the gear? Let's build a shipping
form that keeps a correctly entered street address when the email needs fixing.

## What you'll learn

- Connect named fields to an action and return issues for individual fields.
- Show pending feedback and preserve corrections with or without JavaScript.

Continue from Chapter 10 or run `node checkpoints/create.ts authentication-and-sessions shipping`
and open `.work/shipping`. Stop Vite. Use only fictional data.

## Require sign-in for checkout

The cart is public, so a shopper can reach checkout before signing in. The shipping and
review pages both need a customer. In `routes.ts`, replace the `customer.tsx` layout entry
with this one. Leave the sign-in route and cart where they are.

```ts title="routes.ts" checkpoint="forms-and-validation"
layout('./routes/customer.tsx', [
  route('account', './routes/account.tsx'),
  route('checkout', './routes/checkout.tsx'),
  route('review', './routes/review.tsx'),
]),
```

Both pages now inherit `requireCustomer`, including when a shopper posts the shipping form.

## Return to checkout after sign-in

So far, signing in always takes us to the account page. Someone who just clicked **Checkout**
would have to find their cart and start again. Let's remember which of those two pages they
wanted.

In `routes/customer.tsx`, replace `requireCustomer`. Keep the middleware export and layout
component below it.

```tsx title="routes/customer.tsx" checkpoint="forms-and-validation"
const requireCustomer: RequestMiddleware = ({ context, request }) => {
  const customer = context.get(shopper).customer
  if (!customer) {
    if (new URL(request.url).pathname === '/checkout') {
      return redirect('/sign-in', { search: { next: 'checkout' } })
    }
    return redirect('/sign-in')
  }

  context.set(signedIn, customer)
}
```

Now a signed-out visit to `/checkout` leads to `/sign-in?next=checkout`. In `routes/sign-in.tsx`,
replace the `actions` export. The form submits to the current URL, so the handler can read
`search.next`.

```tsx title="routes/sign-in.tsx" checkpoint="forms-and-validation"
export const actions = {
  enter: action({
    handler(_input: undefined, { context, search }) {
      signIn(context.get(shopper))
      return redirect(search.next === 'checkout' ? '/checkout' : '/account')
    },
  }),
}
```

Anyone can edit a URL. We accept only the single value `checkout` and choose between two
paths written in our code. A missing, repeated or unexpected value goes to `/account`.

## Create the order review page

The starter's `session.server.ts` already has room for a shipping address. Sign-out removes it.
Create `routes/review.tsx`. We'll display the saved address here before adding the order
summary in Chapter 12. A shopper who opens a bookmark too soon goes back to the first
missing step.

```tsx title="routes/review.tsx" checkpoint="forms-and-validation"
import { Link, type LoaderArgs, redirect, type RouteProps } from '@reduxjs/waypoint'

import { shopper } from '../session.server'

type Module = typeof import('./review')

export function loader({ context }: LoaderArgs<Module>) {
  const { shipping, cart } = context.get(shopper)
  if (!cart.size) return redirect('/cart')
  if (!shipping) return redirect('/checkout')
  return { shipping }
}

export default function Review({ data }: RouteProps<Module>) {
  const address = data.shipping
  return (
    <main className="page narrow">
      <title>Review order | Waypoint Outfitters</title>
      <h1>Review order</h1>
      <h2>Ship to</h2>
      <p>
        {address.name} · {address.email}
      </p>
      <p>
        {address.street}, {address.city}, {address.region} {address.postal}
      </p>
      <Link to="/checkout">Edit shipping</Link>
    </main>
  )
}
```

In `routes/cart.tsx`, replace **Continue shopping** with this group.

```tsx title="routes/cart.tsx" checkpoint="forms-and-validation"
<div className="actions">
  {data.items.length > 0 && (
    <Link to="/checkout" className="shop-link">
      Checkout
    </Link>
  )}
  <Link to="/products">Continue shopping</Link>
</div>
```

## Load the shipping form

Create `routes/checkout.tsx`. Start with the imports and the loader. The shopper can come
back here from the review page to edit the address.

```tsx title="routes/checkout.tsx" checkpoint="forms-and-validation"
import { action, Form, type LoaderArgs, redirect, response, type RouteProps } from '@reduxjs/waypoint'
import { useFormStatus } from 'react-dom'

import { shopper } from '../session.server'
import { type Shipping, shippingFields, validateShipping } from '../shipping'

type Module = typeof import('./checkout')

export function loader({ context }: LoaderArgs<Module>) {
  const { cart, shipping } = context.get(shopper)
  if (!cart.size) return redirect('/cart')
  return { shipping: shipping ?? null }
}
```

## Validate the submission on the server

Open the starter's [`shipping.ts`](../../examples/storefront/shipping.ts). The `shippingFields`
list pairs six field names with their labels. The supplied `validateShipping` function
trims each value, checks for missing or repeated fields, and makes a basic email check.
It returns a new address containing only the allowed fields, along with any validation issues.

A shopper can empty the cart in another tab while filling out the form. Check it again in
the action before saving. Append this export to `routes/checkout.tsx`.

```tsx title="routes/checkout.tsx" checkpoint="forms-and-validation"
export const actions = {
  save: action({
    preserve: shippingFields.map(([key]) => key),
    handler(input: Shipping, { context }) {
      const session = context.get(shopper)
      if (!session.cart.size) return redirect('/cart')

      const { shipping, issues } = validateShipping(input)
      if (issues.length) return response({ issues }, { status: 'unprocessable_content' })

      session.shipping = shipping
      return redirect('/review')
    },
  }),
}
```

We call `validateShipping` in the handler because a request can contain values TypeScript
would never let our own code send. If validation succeeds, the action saves the normalized
address in this shopper's session and redirects to `/review`.

## Follow one field through a correction

Suppose Robin enters `robin.example` in the email field. The validator produces an
`ActionIssue` with `path: ['email']` and a message. Returning `response({ issues }, { status: 'unprocessable_content' })`
gives the form an `invalid` result. The handler returns before saving anything.

The render function can now use two parts of the result.

- Find the issue whose `path?.[0]` is `'email'`. Show its message next to the input and
  use `aria-describedby` to connect the two.
- Read `result.values.email` to put the submitted text back in the input. Robin can fix
  the missing `@` without retyping the address.

The `preserve` list comes from the field names we chose in `shippingFields`. An extra field
sent in the request won't be echoed back. Never include secrets in that list or in an issue message.

## Render all six fields

Finish `routes/checkout.tsx` with these components. The loop applies the same steps to each
field, using the saved address when there hasn't been a validation error.

```tsx title="routes/checkout.tsx" checkpoint="forms-and-validation"
function ContinueButton() {
  const { pending } = useFormStatus()
  return <button disabled={pending}>{pending ? 'Saving…' : 'Review order'}</button>
}

export default function Checkout({ data, actions }: RouteProps<Module>) {
  return (
    <main className="page narrow">
      <title>Shipping | Waypoint Outfitters</title>
      <h1>Shipping details</h1>
      <p>Demo checkout. Use fictional details only.</p>
      <Form action={actions.save} noValidate className="shipping" autoComplete="off">
        {(result) => {
          const invalid = result?.status === 'invalid' ? result : null
          return (
            <>
              {invalid && <p role="alert">Check the highlighted fields.</p>}
              {shippingFields.map(([key, label]) => {
                const issue = invalid?.issues.find((item) => item.path?.[0] === key)
                const value = invalid ? invalid.values[key] : data.shipping?.[key]
                return (
                  <div key={key}>
                    <label htmlFor={key}>{label}</label>
                    <input
                      id={key}
                      name={key}
                      type={key === 'email' ? 'email' : 'text'}
                      required
                      defaultValue={typeof value === 'string' ? value : ''}
                      aria-invalid={!!issue}
                      aria-describedby={issue ? key + '-error' : undefined}
                    />
                    {issue && <span id={key + '-error'}>{issue.message}</span>}
                  </div>
                )
              })}
              <ContinueButton />
              {(result?.status === 'failed' || result?.status === 'unanswered') && (
                <p role="alert">Check your connection and try saving again.</p>
              )}
            </>
          )
        }}
      </Form>
    </main>
  )
}
```

`useFormStatus` reads the surrounding form, so it belongs in a child. The form itself passes
its last result to a render function. We use preserved text as each input's `defaultValue`
after a rejection. `aria-describedby` points to that field's explanation and `aria-invalid`
flags the control. `noValidate` lets us try the server checks even when a browser would block
submission.

## Try a correction

Run `pnpm dev`. While signed out, add an item and choose **Checkout** in the cart. Sign in as
Robin. You should land directly on `/checkout` with the same cart count.

Enter Robin Trail, `robin.example`, 12 Pine Lane, CO and 80302. Leave City empty and click
**Review order**. Look for errors next to Email and City. Your other entries should still
be there. Change the email to `robin@example.com`, enter Boulder and submit again.

Try disabling JavaScript and reloading `/checkout` while signed in with the cart intact.
The form can post directly to the page. An invalid submission renders the fields and issues
again, while success redirects. The live pending indicator needs JavaScript. Re-enable it
before continuing.

You've connected server validation to a form that can redisplay an address or move on to
review. Compare your route list and the files in `routes/` using
`node checkpoints/create.ts forms-and-validation check-eleven`.

Continue to [12. Completing an Order](./completing-an-order.md).
