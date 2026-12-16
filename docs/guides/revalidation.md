---
title: Revalidation
description: >-
  Refresh data for the current page with useRevalidate, show progress, and keep the URL and browser
  history in place.
---

Revalidation asks the server for fresh data for the current page. It keeps the URL and browser
history in place. Use it when a change outside the page could make the displayed data stale.

## Add a refresh button

```tsx
import { useNavigation, useRevalidate } from '@reduxjs/waypoint'

export function RefreshButton() {
  const refresh = useRevalidate()
  const navigation = useNavigation()

  return (
    <button onClick={refresh} disabled={navigation.state === 'loading'}>
      {navigation.action === 'revalidate' ? 'Refreshing…' : 'Refresh'}
    </button>
  )
}
```

`useRevalidate` returns a function you call after hydration. Use `useNavigation` for progress. A
manual refresh won't displace a navigation already loading another page.

The server runs middleware and the current route loaders again, including parent layouts. A refresh
also includes [managed components](./components.md#when-does-the-loader-run-again) visible on the
page. React can keep local state in views that stay mounted. An edited application Redux slice keeps
its browser value across refreshes until the next navigation commits.

## After a mutation

By default, a successful [action](./actions.md) triggers revalidation. For instance, after renaming
a project, both a layout heading and a child list can pick up the new name. There's no need to call
`refresh()` again in the success handler.

- A hydrated success normally resolves after the refreshed page commits. Content inside
  [streaming boundaries](./streaming.md) can arrive later. If the refresh fails, the mutation still
  succeeded. Retry the read instead of repeating the write.
- Validation issues and HTTP failures don't trigger this refresh. A redirect can load a fresh
  destination instead. A native form's ordinary success takes the browser back to the page with a
  GET.
- If a navigation was already loading when the answer arrived, Waypoint lets it finish. If that page
  was requested before the change was confirmed, Waypoint refreshes it too.

## Skip the automatic refresh

Set `revalidate: false` if the current page doesn't display the changed data or if you update it
another way. For example, a feedback button can display a receipt from the action.

<!-- typecheck
```ts group="receipt" title="feedback.server.ts"
export declare function recordVote(request: Request): Promise<string>
```
-->

```tsx group="receipt" title="feedback.tsx"
import { action, useAction, type ActionArgs, type RouteProps } from '@reduxjs/waypoint'
import { recordVote } from './feedback.server'

export const actions = {
  helpful: action({
    revalidate: false,
    async handler(_input: undefined, { request }: ActionArgs) {
      return { receipt: await recordVote(request) }
    },
  }),
}

export default function Feedback({ actions }: RouteProps<typeof import('./feedback')>) {
  const { submit, pending, result } = useAction(actions.helpful)
  if (result?.status === 'success') return <p>Thanks. Receipt {result.data.receipt}</p>

  return (
    <button disabled={pending} onClick={() => submit()}>
      Helpful
    </button>
  )
}
```

An ordinary success on the same idle page can resolve immediately. This option can't guarantee that
no refresh occurs. Navigating away or starting another navigation or refresh before the answer
arrives can make the next page stale. A redirect or a confirmed success whose result can't be read
can also require fresh data.

If the changed data lives in [RTK Query](./rtk-query.md), you can invalidate the relevant cache
entries after success instead of refreshing every loader.
