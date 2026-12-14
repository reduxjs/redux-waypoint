---
title: Getting started
sidebar:
  label: Getting Started
  order: 0
---

Build a small React app with two pages and data you can change on the server. You'll need basic React
and TypeScript. Waypoint takes care of the Redux store for you.

- [Introduction](./introduction.md) explains how Waypoint connects a URL to a React component and its data.
- [Installation](./installation.md) takes you from an empty directory to a running app.
- [Quick Start](./quick-start.md) turns that app into a todo list in 5 to 10 minutes. Start here if
  you've already set up the project.

## Follow a link to a todo

Prefer to read a working example first? Find the `Link` in the
[example todo list](../../examples/basic/routes/todos.tsx). Follow `/todos/:id` through the
[route configuration](../../examples/basic/routes.ts) to the
[detail page](../../examples/basic/routes/todo.tsx), where the loader looks up the todo by ID.
