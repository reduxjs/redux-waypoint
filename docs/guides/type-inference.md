---
title: Type Inference
description: >-
  Infer component props from route and managed component exports so TypeScript checks how your views
  use loader data and actions.
---

Hover over `data.name` in this route. TypeScript knows it's a string. Where did that type come from?

```tsx title="message.tsx" route
export function loader({ search }: Route.LoaderArgs) {
  return { name: typeof search.name === 'string' ? search.name : 'visitor' }
}

export default function Message({ data }: Route.Props) {
  return <h1>Hello, {data.name}</h1>
}
```

The loader returns an object with a `name` field. In this file, `Route.Props` uses that return type
for `data`. Try renaming the field to `greeting` in the loader. Your editor will point to
`data.name` in the view as soon as you make the change.

You can write `Route.Props` in every page or layout because the Vite plugin keeps
[`waypoint.d.ts`](./typescript.md#generate-the-application-types) up to date as you add routes. It
connects each module's types to its own exports. You don't need to import `Route` or declare a
second copy of your data.

## Type loader arguments

| Server function           | Default store          | Application store                        |
| ------------------------- | ---------------------- | ---------------------------------------- |
| Page or API route loader  | `Route.LoaderArgs`     | `Route.LoaderArgs<AppStore>`             |
| Managed component loader  | `Component.LoaderArgs` | `Component.LoaderArgs<Inputs, AppStore>` |
| Action's second parameter | `Route.ActionArgs`     | `Route.ActionArgs<AppStore>`             |

Derive `AppStore` from the [store factory](./redux.md) with `ReturnType<typeof createStore>`. All
three functions get the request, context, store, and decoded URL inputs. Use the raw types and
[narrow the values](./parameters.md) in the function. A managed component loader also gets `props`
with the inputs passed in JSX.

## Infer selected and original data

```tsx title="summary.tsx" route
export function loader() {
  return { checkedAt: new Date().toISOString() }
}

export function select(_state: unknown, { loaderData }: Route.SelectArgs) {
  return { day: loaderData.checkedAt.slice(0, 10) }
}

export default function Summary({ loaderData, data }: Route.Props) {
  return <time dateTime={loaderData.checkedAt}>{data.day}</time>
}
```

`Route.SelectArgs` gets `loaderData` from the loader. The selector returns a different object, so
`Route.Props` gives the component both `data.day` and `loaderData.checkedAt`. If you return a
promise in a field, `loaderData` keeps the promise and `data` has the resolved top-level value.

In a [managed component](./components.md#which-props-should-i-declare), use `Component.SelectArgs`
and `Component.Props`. Export a type or interface named `Inputs` for the fields a parent passes in
JSX. The selector sees them under `props`. The view, `Component.PendingProps`, and
`Component.ErrorBoundaryProps` receive the fields directly.

## Pass an action to a child

Suppose a button in your settings page needs to rename the current user. Give it just that action.
`Route.Action<'rename'>` looks up the callable by its key in `actions`.

<!-- typecheck
```ts title="settings.server.ts" group="rename"
export declare function rename(input: { name: string }): Promise<{ name: string }>
```
-->

```tsx title="settings.tsx" group="rename" route
import { action, useAction } from '@reduxjs/waypoint'
import { rename } from './settings.server'

export const actions = { rename: action({ handler: rename }) }

type ButtonProps = { save: Route.Action<'rename'> }

function UseDefault({ save }: ButtonProps) {
  const { submit, pending } = useAction(save)
  return (
    <button disabled={pending} onClick={() => submit({ name: 'Guest' })}>
      Use default
    </button>
  )
}

export default function Settings({ actions }: Route.Props) {
  return <UseDefault save={actions.rename} />
}
```

Try changing `'rename'` to `'save'` in `ButtonProps`. TypeScript checks the name against this
route's actions. It also checks the object you pass to `submit` against the handler's input.

For a control you share across routes, you can use `ActionCall<Input, Data>` to describe a reusable
control independently of a route. The handler declaration itself isn't the callable passed to the
child.

## Check links against your routes

By default, a literal template like `/books/:id` requires an `id` string. To also check that the
template exists, register the inferred type of your [route configuration](./routing.md) once in a
declaration file.

```ts title="routes.ts" group="registration"
import { defineRoutes, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([route('books/:id', './book.tsx')])
```

```ts title="register.d.ts" group="registration"
import type { routes } from './routes'

declare module '@reduxjs/waypoint' {
  interface Register {
    routes: typeof routes
  }
}
```

Include `register.d.ts` in both [TypeScript projects](./typescript.md). Keep the inferred type of
`routes` so the literal patterns survive. Use `Params` to derive the input to a link wrapper.

```tsx group="registration"
import { Link, type Params } from '@reduxjs/waypoint'

export function BookLink({ id }: Params<'/books/:id'>) {
  return (
    <Link to="/books/:id" params={{ id }}>
      Open book
    </Link>
  )
}
```

Registration checks absolute templates containing parameters or splats in `Link`, GET forms,
`useNavigate`, and `redirect`. Concrete URLs and relative links stay open. This registration also
checks full patterns for [ancestor lookups](./parent-route-data.md). Looking up a parent by its
`routeId` works independently of `Register.routes`.

If you're writing a helper outside a route module, you can still import `RouteProps`, `SelectArgs`,
or `ComponentProps` from `@reduxjs/waypoint` and pass the module type explicitly. For instance,
`RouteProps<typeof import('./settings')>` describes the settings page from a neighboring file.
