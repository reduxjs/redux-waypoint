---
title: '11. Forms and Validation'
description: >-
  Build a checkout form that keeps a shopper’s shipping details and shows validation errors beside
  the fields that need attention.
sidebar:
  order: 11
---

You get to the end of a checkout form, click **Review order** and discover you've missed a field.
Having to fill out the whole form again at this point would be frustrating. If Robin leaves the city
blank, we'd like to point out the problem right beside that field and keep the rest of the address.

We'll use the same `Form` we used to sign in, this time with a set of named inputs. We'll validate
them on the server and use the result to help the shopper correct any mistakes. You can try the
whole form with JavaScript turned off, too.

Start with your account pages from Chapter 10 or run
`node checkpoints/create.ts authentication-and-sessions shipping` and start `pnpm dev` in
`.work/shipping`. Please use fictional details throughout.

## Return to checkout after sign-in

We let anyone shop. By the time we ask for a shipping address, we want to know which customer the
order will belong to. Here's how we'll put the checkout and review pages under the customer layout.
We'll update `routes.ts` once we've written both pages.

```ts title="routes.ts" checkpoint="forms-and-validation"
layout('./routes/customer.tsx', [
  route('account', './routes/account.tsx'),
  route('checkout', './routes/checkout.tsx'),
  route('review', './routes/review.tsx'),
]),
```

Both pages and their actions will inherit `requireCustomer`. Follow that middleware through in your
head for a moment. If I click **Checkout** while I'm signed out, it'll send me to sign in, and then
I'll end up looking at my account. I'd much rather continue checking out.

We can carry that choice through the sign-in page in the URL. In `routes/customer.tsx`, replace
`requireCustomer`, leaving the exports below it alone.

```tsx title="routes/customer.tsx" checkpoint="forms-and-validation"
const requireCustomer: Route.Middleware = ({ context, request }) => {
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

Now a signed-out visit to `/checkout` takes us to `/sign-in?next=checkout`. The sign-in form submits
to the current URL, so its action has access to the same search parameters as a loader. Replace the
`actions` export in `routes/sign-in.tsx`.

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

Try reading that last line as if you were the one editing the URL. Even if you put another site's
address in `next`, the only places this action can send you are `/checkout` and `/account`. A
repeated `next` arrives as an array and falls back to the account page too.

## Give the shopper a chance to review the address

Before we write the form, let's give it somewhere to go when it succeeds. Create
`routes/review.tsx`. The starter's session already has room for a shipping address, so we can show
it here and let the shopper go back to correct it.

```tsx title="routes/review.tsx" checkpoint="forms-and-validation"
import { Link, redirect } from '@reduxjs/waypoint'

import { shopper } from '../session.server'

export function loader({ context }: Route.LoaderArgs) {
  const { shipping, cart } = context.get(shopper)
  if (!cart.size) return redirect('/cart')
  if (!shipping) return redirect('/checkout')
  return { shipping }
}

export default function Review({ data }: Route.Props) {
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

A shopper can type `/review` at any time. Once the middleware has checked that they're signed in,
the loader sends them to the first step they still need to complete.

In `routes/cart.tsx`, replace the **Continue shopping** link below the subtotal with this group.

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

## Save a shipping address

Create `routes/checkout.tsx`. Start by loading the address, if we have one. The first time we land
here we'll get `null`. When we follow **Edit shipping** from the review page, we'll get the last
address we saved.

<!-- oxfmt-ignore -->
```tsx title="routes/checkout.tsx" checkpoint="forms-and-validation"
import { action, Form, redirect, response } from '@reduxjs/waypoint'
import { useFormStatus } from 'react-dom'

import { shopper } from '../session.server'
import { type Shipping, shippingFields, validateShipping } from '../shipping'

export function loader({ context }: Route.LoaderArgs) {
  const { cart, shipping } = context.get(shopper)
  if (!cart.size) return redirect('/cart')
  return { shipping: shipping ?? null }
}
```

Have a look at [`shipping.ts`](../../examples/storefront/shipping.ts) in the starter.
`shippingFields` lists the six names and labels we'll use in the form. The supplied
`validateShipping` function trims text, checks for missing or repeated fields and does a basic email
check. It builds an address from the expected fields and returns any problems as a list of
`ActionIssue` objects.

Add this action below the loader.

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

The `name` on each input becomes a key on the object the handler receives. For example, an input
named `city` gives us `input.city`. The `Shipping` type helps us write the handler, but it can't
guarantee what arrived over the network. We validate the address and check the cart again in case
the shopper emptied it in another tab.

Recall the `unprocessable_content` response we used for an invalid quantity. Here the same HTTP 422
response can describe several problems at once. And since we want to show the shopper what they
typed, we tell Waypoint exactly which submitted values it can `preserve` for an invalid result. We
get those names from our list of shipping fields. Be deliberate about that list. You wouldn't want a
password or another secret coming back in the response.

## What should the City field display?

Imagine we've saved an address in Boulder. We go back to edit it, erase “Boulder” and submit without
entering a new city. What should the input say now?

The loader still has “Boulder”. The shopper just told us to clear it. To show both what they typed
and what went wrong, we can give `Form` a function as its child. Waypoint calls it with the latest
form result. Before the first submission, there's no result yet.

Inside that function, we can ask the form result about a single field with
`const city = result?.field('city')`.

- `city?.error` is the first validation message for that field. In this case the validator included
  `path: ['city']` and the message “City is required.”
- `city?.value` is the preserved text. Here it's the empty string. If we haven't submitted a value,
  it's `undefined`.

So our default value is `city?.value ?? data.shipping?.city ?? ''`. Using `||` would put Boulder
back every time we tried to clear the field!

## Finish the form

Every input needs the same treatment. Append the following to `routes/checkout.tsx`. We'll use the
field name as the input's ID and give the message its own ID so assistive technology can read it
with the input.

```tsx title="routes/checkout.tsx" checkpoint="forms-and-validation"
function ContinueButton() {
  const { pending } = useFormStatus()
  return <button disabled={pending}>{pending ? 'Saving…' : 'Review order'}</button>
}

export default function Checkout({ data, actions }: Route.Props) {
  return (
    <main className="page narrow">
      <title>Shipping | Waypoint Outfitters</title>
      <h1>Shipping details</h1>
      <p>Demo checkout. Use fictional details only.</p>
      <Form action={actions.save} noValidate className="shipping" autoComplete="off">
        {(result) => (
          <>
            {result?.status === 'invalid' && <p role="alert">Check the highlighted fields.</p>}
            {shippingFields.map(([key, label]) => {
              const field = result?.field(key)

              return (
                <div key={key}>
                  <label htmlFor={key}>{label}</label>
                  <input
                    id={key}
                    name={key}
                    type={key === 'email' ? 'email' : 'text'}
                    required
                    defaultValue={field?.value ?? data.shipping?.[key] ?? ''}
                    aria-invalid={!!field?.error}
                    aria-describedby={field?.error ? key + '-error' : undefined}
                  />
                  {field?.error && <span id={key + '-error'}>{field.error}</span>}
                </div>
              )
            })}
            <ContinueButton />
            {(result?.status === 'failed' || result?.status === 'unanswered') && (
              <p role="alert">Check your connection and try saving again.</p>
            )}
          </>
        )}
      </Form>
    </main>
  )
}
```

The alert tells us the submission needs attention, and each `aria-describedby` points to the message
for that particular input. We kept `required` to identify the required fields and used `noValidate`
on the form so we can see our server's messages without the browser interrupting the submission
first.

Why put the button in its own component? React's `useFormStatus` reads the status of a parent form.
Rendering `ContinueButton` inside `Form` lets it show “Saving…” while the submission is in progress.
If saving works, the action takes us to the review page. We don't have to watch for success in an
effect.

## Try correcting a mistake

Replace the customer layout entry in `routes.ts` with the
[new routes](#return-to-checkout-after-sign-in) from the start of this chapter. Keep the cart and
sign-in page outside it. Save your changes and run `pnpm typecheck` in another terminal.

Start signed out, add a tent, open the cart and click **Checkout**. Once you continue as Robin, you
should be looking at the shipping form.

1. Enter a made-up name, `robin` for the email and a street. Submit. Check the email message and
   make sure the street is still there.
2. Try `robin@example.com`, complete the address with Boulder as the city and click **Review
   order**. Follow **Edit shipping**, clear the city and submit again. Does the empty input stay
   empty?
3. While you're on `/checkout`, disable JavaScript in the browser and reload. Try an invalid
   submission and then a valid one. Re-enable JavaScript and reload when you're done.

With JavaScript off, the browser sends a regular form POST and loads the response as a document. The
action still validates the address, the page can show preserved values, and the successful response
still redirects. After hydration, Waypoint handles the submission in the current page and we get the
pending feedback too.

Compare your files with `node checkpoints/create.ts forms-and-validation check-eleven`. The review
page shows where we're shipping the gear. In [12. Completing an Order](./completing-an-order.md)
we'll show what's in the box, calculate the total and give Robin a receipt.
