---
title: Accessing Parent Route Data
description: >-
  Reuse data loaded by a parent layout in child routes. Read the displayed data with useRouteData or
  derive a new view in a selector.
---

When a layout already loaded a record, a child page can use it without another request. Use
`useRouteData` in a component to read what the parent is showing. Use `routeData` inside a route
selector to derive a different view of the parent's original result.

## Read what the parent displays

Suppose a project route renders its title above a nested overview.

```ts title="routes.ts"
import { defineRoutes, index, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  route('projects/:id', './project.tsx', [index('./overview.tsx')]),
])
```

<!-- typecheck
```ts title="projects.server.ts" group="project"
export declare function readProject(id: string): Promise<{ title: string; owner: string }>
```
-->

```tsx title="project.tsx" group="project" route
import { readProject } from './projects.server'

export const routeId = 'project'

export async function loader({ params }: Route.LoaderArgs) {
  if (!params.id) throw new Response('Missing ID', { status: 400 })
  return { project: await readProject(params.id) }
}

export default function Project({ data, children }: Route.Props) {
  return (
    <section>
      <h1>{data.project.title}</h1>
      {children}
    </section>
  )
}
```

Notice that `project.tsx` exports `routeId`. We didn't have to add a name to `routes.ts` or change
the URL. This works with [file-based routing](./file-based-routing.md) too. Pick a unique, nonempty
string literal that doesn't start with `/`.

Run `pnpm exec waypoint typegen` after adding the ID. Now the child can use that name to read the
parent's data. Try hovering over `data.project` to see the fields from `readProject`.

```tsx title="overview.tsx" group="project" route
import { useRouteData } from '@reduxjs/waypoint'

export default function Overview() {
  const { data, params } = useRouteData('project')
  return (
    <p>
      Project {params.id} belongs to {data.project.owner}.
    </p>
  )
}
```

The hook returns `params`, `search`, `loaderData`, and `data`. If the parent has a selector, `data`
reflects its selection, including changes caused by Redux updates. Reading the hook itself doesn't
suspend. Reading a promise from `loaderData` with React's `use` can.

## Derive the child's data instead

To display the owner in a different child, add `route('owner', './owner.tsx')` beside the index.
This child can export a selector without a loader.

```tsx title="owner.tsx" group="project" route
export function select(_state: unknown, { routeData }: Route.SelectArgs) {
  const { loaderData } = routeData('project')
  return { owner: loaderData.project.owner }
}

export default function Owner({ data }: Route.Props) {
  return <p>Owned by {data.owner}</p>
}
```

`routeData` comes from the selector arguments. It gives you the ancestor's URL inputs and
`loaderData`. The parent's selected `data` isn't available here. Matched loaders start in parallel,
and all return before selection starts. If the parent returned a promise field, use the selector's
[`read` function](./streaming.md) to wait for it.

## Which routes can I read?

- You can only read an enclosing route or layout. TypeScript checks the name. Waypoint checks that
  the route encloses you when the page renders. An index route can never be the target.
- Two pathless layouts can share a URL pattern. Give each its own ID to tell them apart. If the same
  module appears more than once above you, you get its outermost match.
- Client views and their selectors can only read client routes. A server-only route's selector can
  also read server-only ancestors.
- A [managed component](./components.md) view can call the hook under a known parent. Its selector
  has no `routeData`. For a reusable component, consider passing the value as a prop.

If the parent has no ID, pass its module type and full pattern, for example
`useRouteData<typeof import('./project')>('/projects/:id')`. The same syntax works with `routeData`.
A pattern that matches different enclosing modules is ambiguous and throws.
[Registering your routes](./type-inference.md#check-links-against-your-routes) checks the pattern,
but TypeScript can't tell whether you chose the right module type.
