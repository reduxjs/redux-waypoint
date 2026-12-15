import { action, Form, type LoaderArgs, redirect, response, type RouteProps } from '@reduxjs/waypoint'
import { useFormStatus } from 'react-dom'

import { shopper } from '../session.server'
import { type Shipping, shippingFields, validateShipping } from '../shipping'

type Module = typeof import('./checkout')

export function loader({ context }: LoaderArgs) {
  const { cart, shipping } = context.get(shopper)
  if (!cart.size) return redirect('/cart')
  return { shipping: shipping ?? null }
}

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
