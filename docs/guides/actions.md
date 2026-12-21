---
title: Actions
description: >-
  Define a server action in a Redux Waypoint route, call it from React, and show submission progress
  and results while the page refreshes.
---

Use an action to make a change on the server in response to a user interaction. Declare it in a
route with an interactive view. Waypoint gives the view a function that calls the handler on the
server.

## Declare an action

For example, suppose `addItem` adds a quantity to the current user's cart and returns the new item
count. Check the quantity in the handler and let the server function identify and authorize the cart
from the request.

<!-- typecheck
```ts title="cart.server.ts" group="cart"
export declare function addItem(request: Request, quantity: number): Promise<number>
```
-->

```tsx title="cart.tsx" group="cart" route
import { action, response } from '@reduxjs/waypoint'
import { addItem } from './cart.server'

export const actions = {
  add: action({
    async handler(quantity: number, { request }: Route.ActionArgs) {
      if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10) {
        const issues = [{ message: 'Choose a quantity from 1 to 10.' }]
        return response({ issues }, { status: 422 })
      }

      return { count: await addItem(request, quantity) }
    },
  }),
}
```

The first parameter types the call in your application. The browser can still send untrusted input.
The second parameter also supplies `params`, `search`, `context`, and a new request `store`.
[Middleware](./server.md) runs before the handler. Persist changes somewhere the next request can
read them. The action's store stays on the server.

Use JSON values for inputs and successful return values. A handler can also take no input or return
nothing. Returning a plain object with an `issues` field counts as success. Use
`response({ issues }, { status: 422 })` to report invalid input.

## Calling an action

In the same route module, take `actions` from the component props. The exported declarations
describe the handlers. The prop contains the callable functions.

```tsx group="cart" title="cart.tsx" append
import { useAction } from '@reduxjs/waypoint'

export default function Cart({ actions }: Route.Props) {
  const { submit, pending, result, reset } = useAction(actions.add)

  return (
    <>
      <button disabled={pending} onClick={() => submit(1)}>
        {pending ? 'Adding…' : 'Add one'}
      </button>
      {result?.status === 'success' && <p>Items in cart: {result.data.count}</p>}
      {result?.status === 'invalid' && <p>{result.issues[0]?.message}</p>}
      {result?.status === 'failed' && <p>Could not add item ({result.code}).</p>}
      {result?.status === 'unanswered' && <p>Check your cart before adding another item.</p>}
      {result && <button onClick={reset}>Dismiss</button>}
    </>
  )
}
```

`submit` takes the action's arguments and resolves with the same result, including `redirect`.
Waypoint handles the navigation. If the call rejects, `submit` resolves with
`{ status: 'unanswered' }`. The change may have gone through. Waypoint never retries it.

Each hook starts with `pending` false and `result` null. While the action runs, including any wait
for [revalidation](./revalidation.md), it keeps the previous result. Another `submit` on that hook
sends nothing and resolves to `undefined`. To run code after a successful submission, use
`const answer = await submit(1)` and check `answer?.status === 'success'`.

`reset()` clears the displayed answer. A pending submission can still finish and display its result.
Switching actions or committing a new page visit clears the result and hides late answers. Passing
`{ signal }` as the second argument stops the wait on abort. Before the answer arrives this gives
`unanswered`. After a success arrives, you get that success and the refresh continues.

## Handle a call yourself

Pass `actions.add` to a child as a prop or to a helper like this one in the same module.
[`Route.Action<'add'>`](./type-inference.md#pass-an-action-to-a-child) gets its input and success
types from the handler above. A direct call rejects when Waypoint can't give you an action result.

```tsx group="cart" title="cart.tsx" append
async function addOne(add: Route.Action<'add'>) {
  try {
    const answer = await add(1)
    switch (answer.status) {
      case 'success':
        return 'Items in cart: ' + answer.data.count
      case 'invalid':
        return answer.issues[0]?.message
      case 'failed':
        return 'Request failed with status ' + answer.code
      case 'redirect':
        return 'Opening ' + answer.location
    }
  } catch {
    return 'Check your cart before trying again.'
  }
}
```

A `failed` result means the server answered with an error status, such as a 403 from middleware. The
handler may never have started. A lost reply leaves the outcome unknown. Aborting the wait doesn't
undo a change on the server.

A [redirect](./responses-and-redirects.md) can navigate away from the calling page. Waypoint won't
take you away from a newer visit to follow a late redirect. For named text fields and submissions
that also work without JavaScript, use [Forms and Validation](./forms-and-validation.md).
