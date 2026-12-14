---
title: Sharing state with Redux
sidebar:
  label: Redux Integration
---

Try hiding completed todos, opening a todo, and returning to the list. The app remembers your preference
as you move between pages. This is a good use for Redux, a shared store for application state.

## Keep a preference across pages

The [todo store](../../../examples/basic/store.ts) uses Redux Toolkit to define the preference and how to
change it. The [list route](../../../examples/basic/routes/todos.tsx) combines that preference with the
todos from its loader in `select`.

## Reuse a query result

RTK Query is Redux Toolkit's data fetching and caching library. The
[weather store](../../../examples/rtk-query/store.ts) registers the forecast API. The
[forecast route](../../../examples/rtk-query/routes/forecast.tsx) starts a query on the server and reuses
the result in the browser.

[All guides](../index.md)
