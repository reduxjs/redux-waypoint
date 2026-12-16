---
title: Introduction
description: >-
  See how Redux Waypoint matches a URL to a React component, loads its data on the server, and keeps
  a reading list up to date.
sidebar:
  order: 1
---

Redux Waypoint is a routing framework for React. It uses the URL to figure out which components to
render and what data to load for them on the server.

Suppose we're building a reading list. We've got a React component that takes an array of books and
displays their titles. Now we'd like to click a title and see a page with more information about
that book.

When you click _The Hobbit_, we already have the book handy. We could pass it to the new component
as a prop. But what if you bookmark that page and come back tomorrow? The app starts up with just
the URL, `/books/42`. Where do we get book 42?

And when you finish the book, we'd like you to be able to mark it as read. That's going to affect
both pages. The book page should show when you finished it, and _The Hobbit_ should disappear from
your list of books to read.

With Waypoint, we can describe how to load and update a page's data in the same file as the
component that displays it. Let's start with the list.

## A page and its data

We'll give the list the URL `/books`. In `routes.ts`, the entry
`route('books', './routes/books.tsx')` tells Waypoint which file handles that path. We call that
file a **route module**.

Here's the whole module, with a couple of sample books so you can see the shape of the data.

```tsx title="routes/books.tsx"
import type { RouteProps } from '@reduxjs/waypoint'

type Module = typeof import('./books')

export function loader() {
  return {
    books: [
      { id: '42', title: 'The Hobbit' },
      { id: '57', title: 'A Wizard of Earthsea' },
    ],
  }
}

export default function ReadingList({ data }: RouteProps<Module>) {
  return (
    <main>
      <h1>Reading list</h1>
      <ul>
        {data.books.map((book) => (
          <li key={book.id}>{book.title}</li>
        ))}
      </ul>
    </main>
  )
}
```

Take a look at `data.books.map` in `ReadingList`. Usually, if you wanted to know where the `data`
prop came from, you'd look for a parent component rendering `<ReadingList>`. Here you can find the
answer a few lines up in the same file.

When you open `/books`, Waypoint matches the URL to this module and calls `loader` on the server.
The loader returns an object with a `books` field. Waypoint passes that object to `ReadingList` as
`data`, and React renders the list. By the time the HTML reaches your browser, both titles are
already in it.

We could make `loader` an async function and look up your books in a database. As long as we return
the same shape of data, we can leave `ReadingList` alone.

TypeScript can follow that relationship too. `typeof import('./books')` asks TypeScript for the type
of this file's exports. `RouteProps` uses the return type of `loader` to figure out what's in
`data`. If we changed the field name from `books` to `titles`, our editor would point out the old
name in `data.books.map`.

## Following links and making changes

Remember that bookmark? For the book page, we'd add a route with the pattern `books/:id`. The `:id`
tells Waypoint to take the value in that position in the URL and give it to the loader as
`params.id`. When you open `/books/42`, the loader gets `'42'` and can look up _The Hobbit_
directly.

We could also use Waypoint's `Link` component to turn the title in our list into a link to
`/books/42`. Once React is running in the browser, following that link lets Waypoint update the
existing page without loading a new HTML document. The same book loader runs on the server either
way.

For the “Mark as read” button, we'd write an **action**, a function that runs on the server when the
reader clicks the button. After the action saves the date you finished the book, Waypoint asks the
server for fresh data so the book page can show that date.

Now imagine we've replaced the sample array in our list loader with a query for your unread books.
The next time you visit `/books`, that query leaves out _The Hobbit_. The button doesn't need to
know anything about the list.

## When to use Waypoint

Waypoint is a good fit when people move between pages that read and update the same records. An
online store has much the same problem as our reading list. A shopper can add an item on a product
page, and the cart needs to show it on the next visit. Even the cart count in the header might
depend on that change.

You'll need a server that can run your application code when a request comes in. That's where
Waypoint runs your loaders and actions and where React renders the initial HTML. Vite takes care of
this during development. For production, you can use Waypoint's
[standalone Node.js server](../guides/deploying-to-node.md). A host that only serves static files
can't run those functions.

## What you need to know

If you're comfortable writing React components with props and know a little TypeScript, you have
enough background to get started. You can learn the server side as we go.

You might have noticed that none of our code imports Redux. Waypoint uses Redux to keep track of the
current route in a **store**, a place for application state that different components can read. The
same store stays available as you follow links, even as React removes one page's components and
renders another's.

Waypoint creates the store for you. You can build the whole Quick Start without knowing Redux.
Later, when we want to remember which products a shopper has viewed across several pages, we'll
[add some state of our own](../tutorial/adding-redux.md).

In [Installation](./installation.md) we'll get one page running, then turn it into a todo app in the
[Quick Start](./quick-start.md). We'll write our routes in a configuration file so you can see which
URL goes with each page. You can also look up [file-based routing](../guides/file-based-routing.md)
and [React Server Components](../guides/react-server-components.md) as you need them.
