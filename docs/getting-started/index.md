---
title: Getting started
sidebar:
  label: Getting Started
  order: 0
---

If you know React and TypeScript, you can follow a request through a Waypoint app. You don't need to know Redux
or configure a store to get started.

## Follow a link to a todo

1. Find the `Link` in the [todo list](../../examples/basic/routes/todos.tsx). It fills in `/todos/:id` with
   the ID of the todo you choose.
2. Open the [route configuration](../../examples/basic/routes.ts). The `todos/:id` route names the file
   responsible for that page. Both the list and the detail page share a layout.
3. In the [detail route](../../examples/basic/routes/todo.tsx), the server runs `loader` with `params.id`.
   The default React component receives the result through its `data` prop.
4. Look for `children` in the [layout](../../examples/basic/routes/root.tsx) to see where the detail page
   appears under the shared header.

Explore [routing](../guides/routing/index.md) to see how those routes fit together, or
[run the example](../examples/index.md) to follow the link yourself.
