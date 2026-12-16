---
title: Type Inference
description: >-
  Infer component props from route and managed component exports so TypeScript checks how your views
  use loader data and actions.
---

Waypoint infers the props a component receives from its module's exports. Use the type of the module
itself so a change to a loader or action shows up wherever you use its result.

```tsx title="message.tsx"
import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./message')

export function loader({ search }: LoaderArgs) {
  return { name: typeof search.name === 'string' ? search.name : 'visitor' }
}

export default function Message({ data }: RouteProps<Module>) {
  return <h1>Hello, {data.name}</h1>
}
```

`typeof import('./message')` refers to this file's exports in a type position. It creates no runtime
import. Let TypeScript infer the return type of `loader`. If you rename `name` in the return value,
TypeScript flags `data.name` in the view.

## Type loader arguments

| Server function           | Default store                 | Application store                       |
| ------------------------- | ----------------------------- | --------------------------------------- |
| Route loader              | `LoaderArgs`                  | `LoaderArgs<AppStore>`                  |
| Managed component loader  | `ComponentLoaderArgs<Inputs>` | `ComponentLoaderArgs<Inputs, AppStore>` |
| Action's second parameter | `ActionArgs`                  | `ActionArgs<AppStore>`                  |

Derive `AppStore` from the [store factory](./redux.md) with `ReturnType<typeof createStore>`. All
three functions get the request, context, store, and decoded URL inputs. Use the raw types and
[narrow the values](./parameters.md) in the function. A managed component loader also gets `props`
with the inputs passed in JSX.

## Infer selected and original data

```tsx title="summary.tsx"
import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./summary')

export function loader() {
  return { checkedAt: new Date().toISOString() }
}

export function select(_state: unknown, { loaderData }: SelectArgs<Module>) {
  return { day: loaderData.checkedAt.slice(0, 10) }
}

export default function Summary({ loaderData, data }: RouteProps<Module>) {
  return <time dateTime={loaderData.checkedAt}>{data.day}</time>
}
```

`SelectArgs` infers `loaderData` from the loader alone, so you can refer to the same module while
defining the selector. `RouteProps` also sees the selector result. For a promise field, `loaderData`
keeps the promise and `data` has the resolved top-level value.

A [managed component](./components.md#which-props-should-i-declare) uses
`ComponentProps<Module, Inputs>` and `SelectArgs<Module, Inputs>`. Supply `{}` for empty inputs. Its
fallbacks use `PendingProps<Inputs>` and `ErrorBoundaryProps<Inputs>`.

## Pass an action to a child

Use indexed access to pass the exact callable a route received. The child's prop changes with the
handler's input and success type.

<!-- typecheck
```ts title="settings.server.ts" group="rename"
export declare function rename(input: { name: string }): Promise<{ name: string }>
```
-->

```tsx title="settings.tsx" group="rename"
import { action, useAction, type RouteProps } from '@reduxjs/waypoint'
import { rename } from './settings.server'

export const actions = { rename: action({ handler: rename }) }

type Props = RouteProps<typeof import('./settings')>
type Rename = Props['actions']['rename']

function UseDefault({ save }: { save: Rename }) {
  const { submit, pending } = useAction(save)
  return (
    <button disabled={pending} onClick={() => submit({ name: 'Guest' })}>
      Use default
    </button>
  )
}

export default function Settings({ actions }: Props) {
  return <UseDefault save={actions.rename} />
}
```

Here the server function `rename` checks the submitted name and returns the saved name. You can also
use `ActionCall<Input, Data>` to describe a reusable control independently of a route. The handler
declaration itself isn't the callable passed to the child.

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
`useNavigate`, and `redirect`. Concrete URLs and relative links stay open.
[Ancestor lookups](./parent-route-data.md) check full patterns including static paths, and still
need the ancestor module type. TypeScript can't determine which routes enclose a component at
runtime.
