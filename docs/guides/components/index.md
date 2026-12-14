---
title: Components and rendering
sidebar:
  label: Components and Rendering
---

- **Render a page for a URL.** The [todo detail route](../../../examples/basic/routes/todo.tsx) loads a
  record and renders either the todo or a message that it's missing.
- **Load a reusable component independently.** Each
  [managed product card](../../../examples/managed-components/components/ProductCard.tsx) loads the product
  named by its caller. Adding one card leaves the others visible.
- **Compose Server Components with interactive controls.** The
  [article page](../../../examples/rsc/routes/articles/[slug]/index.server.tsx) renders the text on the
  server and includes a [checkbox](../../../examples/rsc/components/ReadToggle.tsx) that runs in the browser.

## While a component loads

Compare `Pending` and `ErrorBoundary` in the [project route](../../../examples/streaming/routes/project.tsx)
with the `Suspense` boundary around just the activity list. Open the archived project, Comet, to see what
happens when the summary fails.

[All guides](../index.md)
