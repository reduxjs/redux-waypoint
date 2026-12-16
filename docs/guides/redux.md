---
title: Adding Redux to an Application
description: >-
  Add a Redux Toolkit slice to the store Redux Waypoint creates and share application state across
  pages with React Redux.
---

If several pages need the same piece of state, you can keep it in Redux. For example, someone who
hides completed tasks may want that preference to stick when they open a task and return to the
list.

Waypoint already creates a Redux store. Add one piece of application state at a time. Your existing
[loaders](./data.md) can keep returning data directly.

## Keep a preference across pages

A **slice** is a part of the store together with the rules for updating it. Define one with Redux
Toolkit's `createSlice`.

```ts title="preferences.ts" group="preferences"
import { createSlice } from '@reduxjs/toolkit'

export const preferences = createSlice({
  name: 'preferences',
  initialState: { hideCompleted: false },
  reducers: {
    toggleCompleted(state) {
      state.hideCompleted = !state.hideCompleted
    },
  },
})

export const { toggleCompleted } = preferences.actions
```

`toggleCompleted()` creates a Redux action, a message describing a change. The **reducer** applies
that change to the current state. Redux Toolkit lets you write the assignment against a draft and
produces the updated state for you.

Register the reducer under the key you want to read in the store. Export the factory returned by
`defineStore` as the default export of `store.ts` at the Vite root.

```ts title="store.ts" group="preferences"
import { defineStore } from '@reduxjs/waypoint'
import { preferences } from './preferences'

const createStore = defineStore({
  reducer: { preferences: preferences.reducer },
})

export default createStore

export type AppStore = ReturnType<typeof createStore>
export type AppState = ReturnType<AppStore['getState']>
```

The Vite plugin finds `store.ts` or `store.js` automatically. For another location, set
`waypoint({ store: './src/store.ts' })`. Waypoint calls the factory for you and provides the store
to React Redux. It reserves `state.waypoint` for route information, including `pathname` and
`pattern`.

## Read and update state from React

```tsx title="TaskFilter.tsx" group="preferences"
import { useDispatch, useSelector } from 'react-redux'
import { toggleCompleted } from './preferences'
import type { AppState } from './store'

export default function TaskFilter() {
  const dispatch = useDispatch()
  const hidden = useSelector((state: AppState) => state.preferences.hideCompleted)

  return (
    <label>
      <input type="checkbox" checked={hidden} onChange={() => dispatch(toggleCompleted())} />
      Hide completed tasks
    </label>
  )
}
```

`useSelector` reads a value and subscribes the component to changes. `dispatch` sends the action to
the store. Toggling the checkbox updates every subscriber that reads this preference. A Redux action
like this runs locally. Use a [route action](./actions.md) for a server change.

## Combine the preference with loader data

The list can use the same value in its module's `select` function. Here `listTasks` reads the full
list on the server.

<!-- typecheck
```ts title="tasks.server.ts" group="preferences"
export declare function listTasks(): Promise<{ id: string; title: string; done: boolean }[]>
```
-->

```tsx title="tasks.tsx" group="preferences"
import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'
import type { AppState } from './store'
import TaskFilter from './TaskFilter'
import { listTasks } from './tasks.server'

type Module = typeof import('./tasks')

export async function loader() {
  return { tasks: await listTasks() }
}

export function select(state: AppState, { loaderData }: SelectArgs<Module>) {
  const { tasks } = loaderData
  const visible = state.preferences.hideCompleted ? tasks.filter((task) => !task.done) : tasks
  return { visible }
}

export default function Tasks({ data }: RouteProps<Module>) {
  return (
    <>
      <TaskFilter />
      <ul>
        {data.visible.map((task) => (
          <li key={task.id}>{task.title}</li>
        ))}
      </ul>
    </>
  )
}
```

Changing the preference runs the selector again without another request. `loaderData.tasks` still
contains the full list. There's no need to copy those tasks into a reducer.

## How long does state last?

Each server request gets a fresh store. Waypoint sends a snapshot for hydration. Keep secrets out of
it. The browser keeps the same store across client-side navigations, carrying values forward unless
the destination supplies replacements. A full document load starts over. Use the URL for a shareable
filter or a [cookie](./cookies.md) for a persistent preference.

A local edit protects an **entire top-level slice** from incoming updates during streaming and
[revalidation](./revalidation.md) until another navigation commits. Keep browser preferences
separate from lists that loaders need to refresh.

If you customize the `middleware` option of `defineStore`, that middleware handles Redux actions.
[Request middleware](./server.md) handles HTTP requests.

## Reuse a query result

If multiple components fetch the same server resource, [RTK Query](./rtk-query.md) can share cached
results. Waypoint transfers registered query entries individually, including results from
independent managed component requests.
