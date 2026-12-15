import { action, Form, redirect, type RouteProps } from '@reduxjs/waypoint'

import { shopper, signIn } from '../session.server'

type Module = typeof import('./sign-in')

export const actions = {
  enter: action({
    handler(_input: undefined, { context, search }) {
      signIn(context.get(shopper))
      return redirect(search.next === 'checkout' ? '/checkout' : '/account')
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
