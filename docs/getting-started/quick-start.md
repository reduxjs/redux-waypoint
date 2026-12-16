---
title: Quick Start
description: >-
  Build a two-page todo app with Redux Waypoint. Load tasks on the server, navigate between pages,
  and update a task from a React component.
sidebar:
  order: 3
---

In this Quick Start, we'll build a two-page todo app with Redux Waypoint and see how a click in a
React component changes data on the server. You'll need some familiarity with React and TypeScript,
and about 5 to 10 minutes. If you're starting from scratch, follow [Installation](./installation.md)
first.

## The todo app

Let's turn the homepage from Installation into a todo list. You'll be able to click “Water the
plants” to open a page just for that todo. Once you click **Mark done** and go back to the list, you
should see “Water the plants (done)”.

There's no button on the list page itself. As we build it, see if you can work out how it'll pick up
the change.

Open `waypoint-todos` in your editor. If the server is running, stop it with Ctrl+C. We'll keep the
packages and TypeScript configuration from Installation. Each named code block shows the whole file.

## Route configuration

We'll keep the list at `/` and give each todo an address based on its ID. Since the pages at
`/todos/1` and `/todos/2` will look alike, we'd like to use the same component for both. A **route
parameter** lets us write `todos/:id` once and use `id` to look up whichever todo you asked for.

Replace `routes.ts`. We've added `route` to the import and one entry for the detail page.

```ts title="routes.ts" group="browse"
import { defineRoutes, index, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  index('./routes/home.tsx'), // /
  route('todos/:id', './routes/todo.tsx'), // /todos/1, /todos/2, ...
])
```

## Storing todos on the server

Both pages need to agree on which todos we have and whether they're done. Let's give them one place
to look. Create `todos.server.ts` in the project root, right beside `routes.ts`.

```ts title="todos.server.ts" group="browse"
export const todos = [
  { id: '1', title: 'Water the plants', done: false },
  { id: '2', title: 'Pick up milk', done: false },
]
```

The `.server.ts` suffix keeps this module on the server. We're using an array in memory so you can
try out the app without setting up a database. Everyone using this server process shares the list. A
browser refresh leaves it alone, but restarting the server or reloading this module gives us the two
original todos again.

## The todo list page

If you've fetched data in a React component, you may have used an effect to request it when the
component mounts. For our list, that would mean waiting for `Home` to render in the browser before
we could even ask for the todos.

Since we've told Waypoint which component goes with `/`, it can start loading the todos as soon as
it matches that URL on the server. We just need to tell it how to get them. That's the job of a
**loader**.

Replace `routes/home.tsx` with the following.

```tsx title="routes/home.tsx" group="browse"
import { Link, type RouteProps } from '@reduxjs/waypoint'
import { todos } from '../todos.server'

type Module = typeof import('./home')

export function loader() {
  return { todos: structuredClone(todos) }
}

export default function Home({ data }: RouteProps<Module>) {
  return (
    <main>
      <h1>Todos</h1>
      <ul>
        {data.todos.map((todo) => (
          <li key={todo.id}>
            <Link to="/todos/:id" params={{ id: todo.id }}>
              {todo.title}
            </Link>
            {todo.done && ' (done)'}
          </li>
        ))}
      </ul>
    </main>
  )
}
```

Notice where we use the `todos` import. Only the loader reads that array. It uses `structuredClone`
to make a copy for this request and returns it in an object with a field named `todos`. That's how
the list ends up in `data.todos`. The browser gets the copy, and Waypoint's Vite plugin keeps the
loader and `todos.server.ts` on the server.

Try hovering over `todo` inside `map`. TypeScript knows that `done` is a boolean, even though we
haven't written a `Todo` type anywhere. The line `typeof import('./home')` is a type reference to
this very file. `RouteProps<Module>` can look at what our loader returns and work out the type of
`data.todos` from there.

In the first `Link`, `todo.id` is `'1'`. Waypoint fills in `:id` to make a link to `/todos/1`. Let's
get that value back out of the URL on the other page.

## The detail page

Create `routes/todo.tsx`. This time the loader needs an argument. Waypoint passes it an object that
includes `params`, and the `LoaderArgs` type describes that object.

```tsx title="routes/todo.tsx" group="browse"
import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'
import { Link, response } from '@reduxjs/waypoint'
import { todos } from '../todos.server'

type Module = typeof import('./todo')

export function loader({ params }: LoaderArgs) {
  const todo = todos.find((item) => item.id === params.id)
  if (!todo) return response({ todo: null }, { status: 'not_found' })

  return { todo: { ...todo } }
}

export default function Todo({ data }: RouteProps<Module>) {
  const { todo } = data
  if (!todo) return <h1>Todo not found</h1>

  return (
    <main>
      <Link to="/">All todos</Link>
      <h1>{todo.title}</h1>
      <p>{todo.done ? 'Done' : 'Still to do'}</p>
    </main>
  )
}
```

For `/todos/1`, Waypoint passes us `params.id` as the string `'1'`. That's why we used strings for
the IDs in our array. If `find` comes up empty, `response` lets us give the browser a 404 status
(`'not_found'`) and still render `Todo` with `todo: null`. TypeScript knows that's a possibility, so
we check for it before reading `todo.title`.

We've got both pages now. Run these commands from `waypoint-todos`.

```sh
pnpm typecheck
pnpm dev
```

Open the URL Vite prints. Both titles should be links. Click **Water the plants** and you should see
“Still to do” at `/todos/1`. Once React is running in the browser, `Link` asks the server for the
next page without loading a whole new document. Follow **All todos**, then choose **Pick up milk**.
The same component now shows a different title at `/todos/2`.

Try changing the address to `/todos/99`. You'll see “Todo not found”. Change the ID back to `1` and
press Enter. This time you went straight to the detail page without following a link. The loader
still found the right todo because the URL had everything it needed.

## Updating a todo with an action

We could put a `useState` call in `Todo` and change the text when you click a button. That would
work for as long as you're looking at this component. But when you went back to the list, its loader
would read the same two unfinished todos from the server.

Let's update the array on the server. We'll give the detail route an **action** called `setDone`.
The URL already tells us which todo we're editing, so all the button needs to send is the new value
of `done`.

Keep Vite running and replace `routes/todo.tsx`. The loader is unchanged. Look for the new `actions`
export just below it and the button at the bottom of the component.

<!-- typecheck
```ts title="todos.server.ts" group="update"
export const todos = [
  { id: '1', title: 'Water the plants', done: false },
  { id: '2', title: 'Pick up milk', done: false },
]
```
-->

```tsx title="routes/todo.tsx" group="update"
import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'
import { action, Link, response, useAction } from '@reduxjs/waypoint'
import { todos } from '../todos.server'

type Module = typeof import('./todo')

export function loader({ params }: LoaderArgs) {
  const todo = todos.find((item) => item.id === params.id)
  if (!todo) return response({ todo: null }, { status: 'not_found' })

  return { todo: { ...todo } }
}

export const actions = {
  setDone: action({
    handler(done: boolean, { params }) {
      const todo = todos.find((item) => item.id === params.id)
      if (!todo || typeof done !== 'boolean') {
        const issues = [{ message: 'Invalid todo update.' }]
        return response({ issues }, { status: 'unprocessable_content' })
      }

      todo.done = done
    },
  }),
}

export default function Todo({ data, actions }: RouteProps<Module>) {
  const { submit, pending, result } = useAction(actions.setDone)
  const { todo } = data
  if (!todo) return <h1>Todo not found</h1>

  const label = todo.done ? 'Reopen' : 'Mark done'
  const showError = !pending && result && result.status !== 'success'

  return (
    <main>
      <Link to="/">All todos</Link>
      <h1>{todo.title}</h1>
      <p>{todo.done ? 'Done' : 'Still to do'}</p>
      <button disabled={pending} onClick={() => submit(!todo.done)}>
        {pending ? 'Saving…' : label}
      </button>
      {showError && <p role="alert">Refresh to check the todo.</p>}
    </main>
  )
}
```

It would be easy to miss the `actions` prop here because we just exported an object with the same
name. The export describes the work to do on the server. Inside `Todo`, `actions.setDone` comes from
the prop. It's a function Waypoint gives us so we can request that work from the browser.

We pass `actions.setDone` to `useAction` to get a `submit` function and keep track of the request.
While `pending` is true, we disable the button. If we don't get a successful answer, we use `result`
to show a message.

Try changing `submit(!todo.done)` to `submit('true')`. TypeScript should object to the string. The
only place we wrote `boolean` was in the server handler, and now TypeScript can check the value we
send from the button. Undo that edit before trying the button.

## How both pages get the updated todo

On `/todos/1`, click **Mark done**. The status should change to “Done” and the button should now say
**Reopen**.

Follow that click through the code. We started with `todo.done` set to `false`, so the button called
`submit(true)`. Waypoint sent that value to the server. Our handler got `true` as its first argument
and the ID `'1'` from `params.id`.

The handler checks both values before making the change. TypeScript checked our button, but someone
could send a request without using it. If the input is invalid, we return a validation issue with
status 422 (`'unprocessable_content'`).

Now look at the last line of the handler. We assigned `true` to `todo.done` in the server's array
and never returned a new todo to the browser. So how did “Done” get onto the page?

After a successful action, Waypoint runs the current page's loaders again by default. This is called
**revalidation**. The detail loader finds the same todo, this time with `done: true`, and React
renders `Todo` with the new `data` prop. If you slow down the network in your browser's developer
tools, you can see “Saving…” while the button waits for that update.

Click **All todos**. There's **Water the plants (done)**. The list wasn't on screen when we clicked
the button, so its loader didn't run during revalidation. It ran when we followed the link to `/`
and read the array the handler had just changed.

Refresh the browser. The todo should still be done. Now open **Water the plants** in a second tab
and click **Reopen**. The same handler gets `false` this time.

Look at the list in the first tab. It still says “(done)”. Waypoint revalidated the page where you
clicked the button. Refresh the first tab and the label disappears as its loader reads the change
too.

## Where to go next

In [Tutorial: Storefront App](../tutorial/index.md), we'll start with a homepage much like ours.
This time we'll have a shared header with a cart count. When a shopper adds an item, we'll see how
[revalidation](./core-concepts.md#revalidation) can update a second component that's already on
screen.

If you'd like to keep working with todos, the
[runnable todo example](../../examples/basic/README.md) adds a preference for hiding completed items
and a [form for adding new ones](../guides/forms-and-validation.md).
