import { action, type ActionIssue, Form, type LoaderArgs, redirect, response, type RouteProps } from '@reduxjs/waypoint'
import { useFormStatus } from 'react-dom'

import { requireCustomer, type Shipping, shopper } from '../session.server'

type Module = typeof import('./checkout')

export const middleware = [requireCustomer]

export function loader({ context }: LoaderArgs<Module>) {
  const { cart, shipping } = context.get(shopper)
  if (!cart.size) return redirect('/cart')
  return { shipping: shipping ?? null }
}

const fields = [
  ['name', 'Name'],
  ['email', 'Email'],
  ['street', 'Street address'],
  ['city', 'City'],
  ['region', 'Region'],
  ['postal', 'Postal code'],
] as const

export const actions = {
  save: action({
    preserve: ['name', 'email', 'street', 'city', 'region', 'postal'],
    handler(input: Shipping, { context }) {
      const session = context.get(shopper)
      if (!session.cart.size) return redirect('/cart')

      const issues: ActionIssue[] = []
      const shipping: Shipping = { name: '', email: '', street: '', city: '', region: '', postal: '' }

      for (const [key, label] of fields) {
        const value = input?.[key]
        if (typeof value !== 'string' || !value.trim()) {
          issues.push({ path: [key], message: label + ' is required.' })
        } else {
          shipping[key] = value.trim()
        }
      }

      if (shipping.email && !/^[^@\s]+@[^@\s]+$/.test(shipping.email)) {
        issues.push({ path: ['email'], message: 'Enter an email address with an @ sign.' })
      }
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
        {(result) => {
          const invalid = result?.status === 'invalid' ? result : null
          return (
            <>
              {invalid && <p role="alert">Check the highlighted fields.</p>}
              {fields.map(([key, label]) => {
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
