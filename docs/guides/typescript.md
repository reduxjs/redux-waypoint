---
title: TypeScript
sidebar:
  order: 6
---

- **Infer a page's props.** The [todo detail route](../../examples/basic/routes/todo.tsx) uses its
  own module type with `RouteProps`. Change what the loader returns and TypeScript can check how the
  component reads `data`.
- **Check links against your routes.** The
  [optional registration](../../examples/basic/register.d.ts) uses the type of the app's
  [route configuration](../../examples/basic/routes.ts) for `Register.routes`.
- **Type a managed component.** Compare the inputs declared by
  [ProductCard](../../examples/managed-components/components/ProductCard.tsx) with the props
  supplied by the [comparison page](../../examples/managed-components/routes/compare.tsx).

## Type loader arguments

Route and managed component loaders receive `params`, `search`, `request`, `context`, and `store`. A
managed component loader also receives the caller's JSX inputs in `props`.

| Server function                   | Default store                 | Custom store                            |
| --------------------------------- | ----------------------------- | --------------------------------------- |
| Route loader                      | `LoaderArgs`                  | `LoaderArgs<AppStore>`                  |
| Managed component loader          | `ComponentLoaderArgs<Inputs>` | `ComponentLoaderArgs<Inputs, AppStore>` |
| Action handler's second parameter | `ActionArgs`                  | `ActionArgs<AppStore>`                  |

Derive `AppStore` from the [store factory](../../examples/managed-components/store.ts) with
`ReturnType<typeof createStore>`.

For example, a caller can render the following card with `<ProductCard productId="kettle" />`. Use
the same `Inputs` for the loader and the view. The view also needs `Module` so TypeScript can infer
`data` from the loader's return value.

```tsx title="ProductCard.tsx"
import type { ComponentLoaderArgs, ComponentProps } from '@reduxjs/waypoint'

type Inputs = { productId: string }
type Module = typeof import('./ProductCard')

export function loader({ props }: ComponentLoaderArgs<Inputs>) {
  if (props.productId !== 'kettle') throw new Error('Unknown product')

  return { name: 'Electric kettle' }
}

export default function ProductCard({ data }: ComponentProps<Module, Inputs>) {
  return <h2>{data.name}</h2>
}
```

The browser can request a card directly. Check the props and URL values on the server and verify
that the caller can access the requested data.

A component selector uses `SelectArgs<Module, Inputs>` to infer `loaderData`. For its fallback
views, use `PendingProps<Inputs>` and `ErrorBoundaryProps<Inputs>`. These views receive caller
fields directly, so they read `productId` instead of `props.productId`. Route fallbacks use
`PendingProps` and `ErrorBoundaryProps` without type arguments.

## Server and browser types

Compare the todo app's [browser project](../../examples/basic/tsconfig.json) and
[Node project](../../examples/basic/tsconfig.node.json). Each extends a Waypoint preset so the
browser and server files see the globals available in their own environment.

[All guides](./index.md)
