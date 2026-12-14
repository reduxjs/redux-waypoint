---
title: Introduction
sidebar:
  order: 1
---

Redux Waypoint is a routing framework for React. You tell it which component belongs at a URL, how to
load the data for that page, and how a visitor can change it. Waypoint runs the data operations on the
server and gives your React component the results.

## A page and its data

Imagine a reading list at `/books`. In your route configuration, `route('books', './routes/books.tsx')`
connects that URL to a file. That file is a **route module**.

```tsx title="routes/books.tsx"
import type { RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./books')

export function loader() {
  return { books: ['The Hobbit', 'A Wizard of Earthsea'] }
}

export default function ReadingList({ data }: RouteProps<Module>) {
  return (
    <main>
      <h1>Reading list</h1>
      <ul>
        {data.books.map((title) => (
          <li key={title}>{title}</li>
        ))}
      </ul>
    </main>
  )
}
```

When you open `/books`, Waypoint matches the URL, runs `loader` on the server, and renders
`ReadingList` with the two titles. You can replace the sample array with a database query later.
The component still reads `data.books`, and the browser never needs database access.

`Module` is the type of this file's exports. `RouteProps<Module>` uses the loader's return type to
work out the component's props. TypeScript knows each title is a string. If you rename `books` in the
loader's return value, your editor will point to the place in the component that needs to change.

## Following links and making changes

Suppose you give each book its own page. A `Link` can take a reader from the list to `/books/42`.
Once React is running in the browser, Waypoint asks the server for the destination and updates the
page without reloading the whole document. The reader can also bookmark that URL and open it directly.

To let a reader mark a book as finished, export an `actions` object from the detail route. A button
can call an action through the component's `actions` prop. The handler runs on the server, checks the
input, and saves the change. After a successful action, Waypoint runs the current page's loaders again
by default. The component gets fresh data without having to keep a second copy of the book up to date.

## When to use Waypoint

Waypoint fits applications where people move between pages and work with changing data, like a project
tracker, an online store, or a shared reading list. You need a server to handle requests, run loaders
and actions, and render pages. During development Vite runs the server. For production, Waypoint
includes a standalone Node.js server.

React renders your components. Waypoint uses Redux to track the current route and keep shared
application state available as you navigate. Later you might use Redux directly to remember a
preference like hiding finished books across pages.

## What you need to know

If you can write a React component with props and use basic TypeScript, you're ready for the
[Quick Start](./quick-start.md). Waypoint creates a Redux store for you, so you can get started
without learning Redux or configuring a store.

These pages use **config-based routing** so you can see the URL and its module side by side.
Waypoint also supports [file-based routing](../guides/routing.md#file-based-routing) and
[React Server Components](../guides/components.md). You can explore both later.

Want to see how a page changes as you navigate and save edits? Read [Core Concepts](./core-concepts.md).

Continue to [Installation](./installation.md) to get your first page running.
