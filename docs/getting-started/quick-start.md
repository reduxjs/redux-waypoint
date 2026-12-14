---
title: Quick Start
sidebar:
  order: 3
---

In the next 5 to 10 minutes, you'll turn the page from [Installation](./installation.md) into a todo
list. You'll follow a link to a single todo, mark it done, and see the change when you return to the list.

Start in `waypoint-todos` with the server stopped (Ctrl+C). Keep the package and TypeScript settings
from Installation. Each named code block below shows the entire file to create or replace.

## Define the two routes

Replace `vite.config.ts`. Keep the home page at `/` and add a route for a single todo.

```ts title="vite.config.ts" group="browse"
import { defineRoutes, index, route } from '@reduxjs/waypoint'
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

const routes = defineRoutes([
  index('./routes/home.tsx'),
  // Waypoint passes the :id segment to the loader as params.id.
  route('todos/:id', './routes/todo.tsx'),
])

export default defineConfig({
  plugins: [waypoint({ routes })],
})
```

The `:id` part of the path is a **route parameter**. Both `/todos/1` and `/todos/2` use the same file.
The value of `id` tells the page which todo to show.

## Give the server some data

Create `todos.server.ts` next to `vite.config.ts`. Both pages will read the same two todos.

```ts title="todos.server.ts" group="browse"
export const todos = [
  { id: '1', title: 'Water the plants', done: false },
  { id: '2', title: 'Pick up milk', done: false },
]
```

The `.server.ts` suffix keeps this module on the server. Everyone using this server process shares the
same list. Changes survive a browser refresh but disappear when the server restarts or reloads this
module. A real app would save the todos in persistent storage.

## Load the list and add links

Replace `routes/home.tsx`. Export a `loader` alongside your React component. Waypoint runs the loader
on the server and passes the result to the component as `data`.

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

`structuredClone` takes a snapshot of the list for this request. `RouteProps` uses the type of the
current module, `typeof import('./home')`, to infer the shape of `data` from the loader. Hover over
`todo` in your editor to see its `id`, `title`, and `done` fields.

`Link` fills in `:id` with the value from `params`. The first link points to `/todos/1`. Once React
is running, clicking the link loads the next page without reloading the document.

## Read the ID from the URL

Create `routes/todo.tsx`. The loader receives the ID from the URL as `params.id`. Route parameters
are strings, so you can compare the ID directly with the IDs in the list.

```tsx title="routes/todo.tsx" group="browse"
import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'
import { Link, response } from '@reduxjs/waypoint'
import { todos } from '../todos.server'

type Module = typeof import('./todo')

export function loader({ params }: LoaderArgs<Module>) {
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

`LoaderArgs<Module>` gives the loader typed access to `params`. If the list has no todo with that ID,
`response` lets the page render with `todo: null` and an HTTP status of 404 (`not_found`).

Run the app from the project root.

```sh
pnpm typecheck
pnpm dev
```

Open the URL Vite prints. Click **Water the plants** and check that the address ends in `/todos/1`.
Use **All todos** to go back, then open **Pick up milk**. The same component now shows a different
title at `/todos/2`. Try `/todos/99` to see the missing todo message.

## Mark a todo done

The page can read a todo. To change it, give the route an **action**. Replace `routes/todo.tsx`
with this version. The loader stays the same. The new `actions` export describes the server operation,
and the button calls it through the component's `actions` prop.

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
import { action, Link, response } from '@reduxjs/waypoint'
import { todos } from '../todos.server'

type Module = typeof import('./todo')

export function loader({ params }: LoaderArgs<Module>) {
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
  const { todo } = data
  if (!todo) return <h1>Todo not found</h1>

  const toggle = () => actions.setDone(!todo.done)
  const label = todo.done ? 'Reopen' : 'Mark done'

  return (
    <main>
      <Link to="/">All todos</Link>
      <h1>{todo.title}</h1>
      <p>{todo.done ? 'Done' : 'Still to do'}</p>
      <button onClick={toggle}>{label}</button>
    </main>
  )
}
```

The button sends the new value of `done`. The handler already has the ID from the URL. TypeScript
infers that `actions.setDone` takes a boolean from the handler's first parameter. Anyone can send a
request to the server, so the handler checks the input before changing the todo. If the check fails,
`response` reports a validation issue with status 422 (`unprocessable_content`).

## See the list refresh

Open `/todos/1` and click **Mark done**. The status changes to **Done** and the button becomes
**Reopen**. After the action succeeds, Waypoint runs the detail loader again. React renders the updated
todo from `data`. You didn't have to update a second copy in React state.

Click **All todos**. The list loader reads the same server data, so the first item now says
**Water the plants (done)**. Reload the page to check that it's still done. Open the item again
and click **Reopen** to undo the change.

## Next steps

- Read about [revalidation](./core-concepts.md#revalidation) in Core Concepts to see when a page refreshes.
- Preview [Tutorial: Storefront App](../tutorial/index.md) to see how these ideas fit into a larger app.
- Explore [routing](../guides/routing.md) to share a layout across pages.
- See the [data guide](../guides/data.md) for forms, validation, and refreshing data.
- Compare your app with the [runnable todo example](../../examples/basic/README.md).
