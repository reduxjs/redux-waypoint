---
title: Navigation and Links
description: >-
  Link to routes in Redux Waypoint, navigate from an event handler, and show progress while the next
  page loads.
---

Use `Link` when someone can follow a link to another page. It renders an anchor with a concrete
`href`, so users can copy its address, open a new tab, or follow it before React starts.

```tsx
import { Link } from '@reduxjs/waypoint'

export function ReviewsLink({ id }: { id: string }) {
  return (
    <Link to="/books/:id" params={{ id }} search={{ tab: 'reviews' }}>
      Read reviews
    </Link>
  )
}
```

With `id="42"` the address is `/books/42?tab=reviews`. Pass decoded strings for path parameters.
Waypoint encodes them and TypeScript checks the names against the template. For a splat, use
`params={{ '*': 'photos/lake.jpg' }}`. The slashes within a splat separate segments.

After hydration Waypoint handles ordinary same-window clicks within the app. It asks the server for
the destination and updates the existing React tree. Shared layouts can keep their state. Modified
clicks, downloads, and links targeting another window keep the browser's behavior.

Use a regular anchor like `<a href="/feed">RSS feed</a>` to link to a resource served by an
[API route](./api-routes.md).

## Link relative to a route

Suppose a `projects/:id` route has a child `tasks`. At `/projects/42/tasks`, the project layout can
link to a sibling of the tasks page without knowing which child is visible.

```tsx
import { Link } from '@reduxjs/waypoint'

export function ProjectNav() {
  return (
    <nav>
      <Link to=".">Overview</Link>
      <Link to="tasks">Tasks</Link>
      <Link to="settings">Settings</Link>
    </nav>
  )
}
```

Rendered in the project layout, `settings` resolves to `/projects/42/settings`. In the tasks route,
use `../settings` instead. Each leading `..` goes up one route that contributed to the path. A
single declaration like `projects/:id` counts as one step. Only absolute path templates interpolate
`params`.

A destination starting with `?` or `#` refers to the whole current page, even inside a layout.
`?page=2` replaces the query. `#comments` keeps it. Passing a `search` object replaces the query on
an internal destination, and `search={{}}` clears it.

## Navigate from an event handler

Use `useNavigate` for an interaction such as switching workspaces with a select menu.

```tsx
import { useNavigate } from '@reduxjs/waypoint'

export function WorkspacePicker() {
  const navigate = useNavigate()

  return (
    <select
      aria-label="Workspace"
      defaultValue=""
      onChange={(event) => navigate('/workspaces/:id', { params: { id: event.target.value } })}
    >
      <option value="" disabled>
        Choose a workspace
      </option>
      <option value="design">Design</option>
      <option value="support">Support</option>
    </select>
  )
}
```

The hook resolves paths like `Link`. If the server decides where to go after a save, return a
[redirect](./responses-and-redirects.md) from the action instead.

## Choose history and scroll behavior

```tsx
import { Link } from '@reduxjs/waypoint'

const compact = (
  <Link to="?view=compact" replace scroll={false}>
    Compact view
  </Link>
)
```

Navigation adds a history entry by default. Use `replace` or pass `{ replace: true }` to `navigate`
to replace the current entry. Back will skip the previous view setting.

Client-side navigation normally scrolls to the fragment or the page start and keeps the reading
position for query-only changes. Set `scroll` to `true` to request scrolling or `false` to keep the
position. Back and Forward restore their saved positions.

## Show a navigation indicator

```tsx
import { useNavigation } from '@reduxjs/waypoint'

export function Progress() {
  const navigation = useNavigation()
  if (navigation.state === 'idle') return null

  return (
    <p role="status">
      {navigation.action === 'revalidate' ? 'Refreshing…' : 'Opening ' + navigation.destination}
    </p>
  )
}
```

Render this in a shared layout. The hook starts idle on the server. While loading, `action`
distinguishes a new entry (`push`), replacement (`replace`), Back or Forward (`traverse`), and
[revalidation](./revalidation.md). The destination can finish opening while individual parts of the
page are still [streaming](./streaming.md).
