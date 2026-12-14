---
title: Routing and navigation
sidebar:
  label: Routing
---

The [todo app](../../../examples/basic/routes.ts) defines routes in one place and passes them to
[the Vite plugin](../../../examples/basic/vite.config.ts). This is the config-based approach used throughout
the docs.

- **Nest pages under a shared layout.** In the [project workspace](../../../examples/ancestor-data/routes.ts),
  the overview is the index at `/projects/:projectId`. The tasks page adds `/tasks` to that URL.
- **Keep filters in the URL.** The [book catalog](../../../examples/file-routing/routes/books/layout.tsx)
  links to a genre using `search`. The [list loader](../../../examples/file-routing/routes/books/index.tsx)
  checks the values and chooses a sort order.

## File-based routing

The [book catalog's Vite config](../../../examples/file-routing/vite.config.ts) calls `waypoint()` without a
route list. Waypoint then discovers routes in `routes/`. Compare the
[book detail route](../../../examples/file-routing/routes/books/[bookId]/index.tsx) with the
[catch-all route](../../../examples/file-routing/routes/[...]/index.tsx) for unmatched paths.

[All guides](../index.md)
