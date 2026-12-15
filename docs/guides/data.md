---
title: Loading and updating data
sidebar:
  label: Loading and Updating Data
  order: 2
---

Start with the [contact editor](../../examples/forms/routes/contact.tsx). In the same file, `loader` reads
a contact, `actions.save` handles edits, and `Form` shows validation issues alongside the submitted values.

## Calling an action

A route with a client view receives a callable for each action in its `actions` prop.

- **Call the action directly** with `await actions.add(1)` when your code manages the request itself.
  Handle the returned `ActionResult` and catch rejections, including aborts.
- **Use `useAction`** for an interactive control that needs pending state and feedback, like each
  [todo's Done button](../../examples/basic/routes/todos.tsx). Pass the callable to the hook, including
  when a parent passes it down as a prop.
- **Use a mutation `Form`** to submit named fields, keep selected values after validation, or support submissions
  before hydration and without JavaScript. Use React's `useFormStatus` inside the form for pending state.

```tsx
import type { ActionCall } from '@reduxjs/waypoint'

import { useAction } from '@reduxjs/waypoint'

function AddToCart({ add }: { add: ActionCall<number, { count: number }> }) {
  const { submit, pending, result, reset } = useAction(add)

  return (
    <>
      <button disabled={pending} onClick={() => submit(1)}>
        {pending ? 'Adding…' : 'Add to cart'}
      </button>
      {result?.status === 'success' && <p>Items in cart: {result.data.count}</p>}
      {result?.status === 'invalid' && <p>{result.issues[0]?.message}</p>}
      {result?.status === 'failed' && <p>The server returned an error ({result.code}).</p>}
      {result?.status === 'unanswered' && <p>Check your cart before adding another item.</p>}
      {result && <button onClick={reset}>Dismiss</button>}
    </>
  )
}
```

`submit` takes the action's arguments and resolves with the same result, including `redirect`.
Waypoint handles the navigation. If the call rejects, `submit` resolves with `{ status: 'unanswered' }`.
The change may have gone through. Waypoint never retries it.

Each hook starts with `pending` false and `result` null. While the action runs, including any wait for
[revalidation](../getting-started/core-concepts.md#revalidation), it keeps the previous result.
Another `submit` on that hook sends nothing and resolves to `undefined`. To run code after a successful
submission, use `const answer = await submit(1)` and check `answer?.status === 'success'`.

`reset()` clears the displayed answer. A pending submission can still finish and display its result.
Switching actions or committing a new page visit clears the result and hides late answers.
Passing `{ signal }` as the second argument stops the wait on abort. Before the answer arrives this
gives `unanswered`. After a success arrives, you get that success and the refresh continues.

## Where does the next value come from?

- **After a change**, Waypoint normally refreshes the page's loaders. The
  [activity feed](../../examples/activity-feed/routes/activity.tsx) opts out with `revalidate: false` and
  refreshes its [RTK Query cache](./redux.md) after a successful post.
- **From a parent route**, the [project overview](../../examples/ancestor-data/routes/overview.tsx)
  reads what the parent displays with `useRouteData`. The [task list](../../examples/ancestor-data/routes/tasks.tsx)
  uses `routeData` inside `select` to read the parent's loader result.
- **From a slow request**, the [project dashboard](../../examples/streaming/routes/project.tsx)
  returns promises for the summary and activity so each can appear when it's ready.

[All guides](./index.md)
