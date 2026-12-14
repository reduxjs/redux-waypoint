---
title: Loading and updating data
sidebar:
  label: Loading and Updating Data
---

Start with the [contact editor](../../../examples/forms/routes/contact.tsx). In the same file, `loader` reads
a contact, `actions.save` handles edits, and `Form` shows validation issues alongside the submitted values.

## Where does the next value come from?

- **After a change**, Waypoint normally refreshes the page's loaders. The
  [activity feed](../../../examples/activity-feed/routes/activity.tsx) opts out with `revalidate: false` and
  refreshes its [RTK Query cache](../redux/index.md) after a successful post.
- **From a parent route**, the [project overview](../../../examples/ancestor-data/routes/overview.tsx)
  reads what the parent displays with `useRouteData`. The [task list](../../../examples/ancestor-data/routes/tasks.tsx)
  uses `routeData` inside `select` to read the parent's loader result.
- **From a slow request**, the [project dashboard](../../../examples/streaming/routes/project.tsx)
  returns promises for the summary and activity so each can appear when it's ready.

[All guides](../index.md)
