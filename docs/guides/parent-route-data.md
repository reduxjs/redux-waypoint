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

```tsx title="project.tsx" group="project"
import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'
import { readProject } from './projects.server'

export async function loader({ params }: LoaderArgs) {
  if (!params.id) throw new Response('Missing ID', { status: 400 })
  return { project: await readProject(params.id) }
}

export default function Project({ data, children }: RouteProps<typeof import('./project')>) {
  return (
    <section>
      <h1>{data.project.title}</h1>
      {children}
    </section>
  )
}
```

Pass the parent's module type and its **full path pattern** to the hook. At `/projects/42` the
pattern is still `/projects/:id`.

```tsx title="overview.tsx" group="project"
import { useRouteData } from '@reduxjs/waypoint'

type Project = typeof import('./project')

export default function Overview() {
  const { data, params } = useRouteData<Project>('/projects/:id')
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

```tsx title="owner.tsx" group="project"
import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'

type Project = typeof import('./project')
type Module = typeof import('./owner')

export function select(_state: unknown, { routeData }: SelectArgs<Module>) {
  const { loaderData } = routeData<Project>('/projects/:id')
  return { owner: loaderData.project.owner }
}

export default function Owner({ data }: RouteProps<Module>) {
  return <p>Owned by {data.owner}</p>
}
```

`routeData` comes from the selector arguments. It gives you the ancestor's URL inputs and
`loaderData`. The parent's selected `data` isn't available here. Matched loaders start in parallel,
and all return before selection starts. If the parent returned a promise field, use the selector's
[`read` function](./streaming.md) to wait for it.

## Which routes can I read?

- Name an enclosing route or layout. An index shares its parent's pattern and is never the target. A
  missing match or different enclosing files with the same pattern throws. Give a pathless layout
  its own path or pass its data down explicitly if the pattern would be ambiguous.
- The module type describes the result. TypeScript can't verify that you paired it with the right
  pattern.
- Client views and their selectors can only read client routes. A server-only route's selector can
  also read server-only ancestors.
- A [managed component](./components.md) view can call the hook under a known parent. Its selector
  has no `routeData`. For a reusable component, consider passing the value as a prop.
