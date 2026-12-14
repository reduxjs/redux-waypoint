---
title: TypeScript
---

- **Infer a page's props.** The [todo detail route](../../../examples/basic/routes/todo.tsx) uses its own
  module type with `RouteProps`. Change what the loader returns and TypeScript can check how the component
  reads `data`.
- **Check links against your routes.** The [optional registration](../../../examples/basic/register.d.ts)
  uses the type of the app's [route configuration](../../../examples/basic/routes.ts) for `Register.routes`.
- **Type a managed component.** Compare the inputs declared by
  [ProductCard](../../../examples/managed-components/components/ProductCard.tsx) with the props supplied by
  the [comparison page](../../../examples/managed-components/routes/compare.tsx).

## Server and browser types

Compare the todo app's [browser project](../../../examples/basic/tsconfig.json) and
[Node project](../../../examples/basic/tsconfig.node.json). Each extends a Waypoint preset so the browser
and server files see the globals available in their own environment.

[All guides](../index.md)
