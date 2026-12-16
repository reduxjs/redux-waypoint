---
title: Managed Components
description: >-
  Give a React component its own server loader. Learn how Redux Waypoint passes props to the loader
  and supplies data when the component renders.
---

A managed component is a React component that can load its own data. Render it anywhere in the
component tree and pass it props as usual. Waypoint runs its loader on the server and supplies the
result to the component.

**Rendering the component is enough to load it.** A parent can reveal a new component in response to
a click, without navigating, changing the URL, or reloading the rest of the page.

```tsx title="components/LocalTime.tsx" group="clock"
import type { ComponentLoaderArgs, ComponentProps } from '@reduxjs/waypoint'

type Inputs = { zone: string }
type Module = typeof import('./LocalTime')

export function loader({ props }: ComponentLoaderArgs<Inputs>) {
  const time = new Date().toLocaleTimeString('en-US', { timeZone: props.zone })
  return { time }
}

export default function LocalTime({ zone, data }: ComponentProps<Module, Inputs>) {
  return (
    <p>
      {zone}: {data.time}
    </p>
  )
}
```

```tsx title="Times.tsx" group="clock"
import LocalTime from './components/LocalTime'

export default function Times() {
  return <LocalTime zone="Europe/Paris" />
}
```

The parent supplies `zone`. The loader reads `props.zone` and returns a record with one field,
`time`. The component receives both `zone` and `data.time`. This shows the time when the server ran
the loader. Rerendering the parent won't advance the time.

If TypeScript asks the parent for `data` or `loaderData`, set
`"jsxImportSource": "@reduxjs/waypoint"` in your application's `compilerOptions`. The
[TypeScript configuration](./typescript.md) shows where that setting goes.

## While a component loads

Add this optional `Pending` export to `components/LocalTime.tsx` alongside the loader and the
default component. Like the view, it receives `zone` directly.

```tsx
import type { PendingProps } from '@reduxjs/waypoint'

export function Pending({ zone }: PendingProps<{ zone: string }>) {
  return <p role="status">Checking the time in {zone}…</p>
}
```

With `Pending`, Waypoint gives each instance its own Suspense boundary. Only the clock that's
waiting shows the fallback. If you omit `Pending`, loading can suspend an enclosing boundary and
replace more of the page with its fallback.

## Load data without navigating

With `Pending` in place, use ordinary React state to show a second clock on demand.

```tsx title="TimePicker.tsx" group="clock"
import { useState } from 'react'
import LocalTime from './components/LocalTime'

export default function TimePicker() {
  const [showTokyo, setShowTokyo] = useState(false)

  return (
    <>
      <LocalTime zone="Europe/Paris" />
      <button onClick={() => setShowTokyo(!showTokyo)}>
        {showTokyo ? 'Hide Tokyo' : 'Show Tokyo'}
      </button>
      {showTokyo && <LocalTime zone="Asia/Tokyo" />}
    </>
  )
}
```

On a direct visit, Waypoint renders the Paris time on the server. Its loader runs after the matched
route loaders return and shares their request context and store. Waypoint includes the result in the
page so React can hydrate that instance without asking for it again.

Click **Show Tokyo** and React renders a second `LocalTime`. Waypoint calls its loader on the server
without navigating or changing the URL. While Tokyo loads, its `Pending` view can show “Checking the
time in Asia/Tokyo…”. The Paris clock and the button sit outside Tokyo's boundary, so Paris stays
visible and you can click **Hide Tokyo** even before the result arrives. Try throttling the network
in your browser's developer tools to see the fallback.

An independent load runs application and matched route middleware again. It uses a fresh store and
runs only the component loader. It can update [RTK Query](./rtk-query.md) entries in the browser,
but changes to ordinary Redux slices in that request stay on the server.

## How does Waypoint find the loader?

By default, the Vite plugin looks under `components/` in the project root, including subdirectories.
Use `waypoint({ componentsDir: 'src/components' })` to move it. Use a regular `.tsx` filename and a
default component export. Waypoint manages the module if it also exports at least one of these
values.

| Export          | What it does                                       |
| --------------- | -------------------------------------------------- |
| `loader`        | Reads data on the server using the caller's props. |
| `select`        | Chooses the data the component displays.           |
| `Pending`       | Renders while the component waits.                 |
| `ErrorBoundary` | Renders if loading or selecting data fails.        |

A file with just a default component stays an ordinary React component. A managed component with
only a selector can read existing state in the browser without a loader request.

If you've used Server Components in Next.js, the idea of keeping server work close to the UI may
feel familiar. Here the Vite plugin separates the loader and its server dependencies from the
interactive view. The view can render to HTML on the server and use state and event handlers in the
browser. A [React Server Component](./react-server-components.md) itself runs only on the server.

## Which props should I declare?

Use an ordinary type or interface for the fields the parent supplies. Pass it to both
`ComponentLoaderArgs<Inputs>` and `ComponentProps<Module, Inputs>`. The module type is a reference
to the file's own exports. It lets TypeScript infer what the loader returned.

- In JSX, the [Waypoint JSX types](./typescript.md) require `zone` and check that it's a string. Use
  `{}` for a component with no caller inputs.
- In the loader, `props` contains the inputs. `params` and `search` are separate arguments for the
  current URL. You also get `request`, `context`, and `store`.
- In the view, caller fields are top-level props alongside `params`, `search`, `loaderData`, and
  `data`. Keep these four names and `retry` out of `Inputs`.
- `loaderData` holds the original record. Without a selector, `data` has those same fields with
  top-level promises resolved. With a selector, `data` comes from its result. Both records reach the
  browser, so leave private fields on the server.

### Check inputs on the server

TypeScript checks calls from your code. A browser can also request a component directly and choose
both the props and the page URL. For example, to support only two time zones, check the received
value before using it.

```ts
import type { ComponentLoaderArgs } from '@reduxjs/waypoint'

interface Inputs {
  zone: string
}

export function loader({ props, search }: ComponentLoaderArgs<Inputs>) {
  const { zone } = props
  if (zone !== 'Europe/Paris' && zone !== 'Asia/Tokyo') {
    throw new Error('Unsupported time zone')
  }

  const hour12 = search.clock === '12'
  return { time: new Date().toLocaleTimeString('en-US', { timeZone: zone, hour12 }) }
}
```

For private data, [check access](./authentication.md) to the requested record in the loader, even if
you only render the component on a protected page.

### Pass content as children

Inputs travel as JSON. Use strings, booleans, finite numbers, `null`, plain objects, and arrays of
those values. An optional object field can be omitted. Each array entry needs a value. Functions,
dates, cyclic objects, and JSX don't belong in the input record. Prefer small inputs like a record
ID.

Declare `children` separately as a `ReactNode`. Here's a version of `LocalTime` that accepts a
caption.

```tsx title="components/LocalTime.tsx" group="caption"
import type { ComponentLoaderArgs, ComponentProps } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

type Inputs = { zone: string }
type Module = typeof import('./LocalTime')
type Props = ComponentProps<Module, Inputs> & { children: ReactNode }

export function loader({ props }: ComponentLoaderArgs<Inputs>) {
  return { time: new Date().toLocaleTimeString('en-US', { timeZone: props.zone }) }
}

export default function LocalTime({ zone, data, children }: Props) {
  return (
    <p>
      {children} ({zone}): {data.time}
    </p>
  )
}
```

```tsx group="caption"
import LocalTime from './components/LocalTime'

const office = <LocalTime zone="Europe/Paris">Office</LocalTime>
```

Render the content as received. It belongs to the caller and never goes to the loader or selector.
Changing just the caption doesn't change the data being requested.

## When does the loader run again?

**Does rerendering the parent cause another request?** No. A mounted component keeps its result when
its inputs have the same values, even if the parent creates a new object on each render.

**What happens when I change a prop?** Changing `zone` from Paris to Tokyo resets the view's local
React state. Waypoint looks for a result for the new inputs and runs the loader if it can't reuse
one. Changing only `children` doesn't affect the loader.

**What if two clocks have the same props?** Two instances of the same component with equivalent
inputs share a loader run during the same server render. Each has its own React state. Adding
another Paris clock in the browser can still require a request, even if the initial page already
showed Paris. If you add two Tokyo clocks in the browser, they share one independent request.

**What if I hide Tokyo and show it again?** Hiding it doesn't cancel its independent load. Until you
navigate or refresh the page data, showing it again with the same props reuses the pending request
or its result. Unmounting still discards the clock's local React state.

**What happens on navigation or [revalidation](./revalidation.md)?** Waypoint loads fresh data for
the new or refreshed page. A clock in a shared layout can stay mounted and receive a new time.
Revalidation also refreshes clocks you revealed in the browser that are still visible. Independent
loads from before the navigation or refresh don't carry over.

## Select what the view needs

A loader result alone needs no custom store or selector. If you already keep a display preference in
[Redux](./redux.md), you can combine it with the loader result and the caller's props. This version
of the module loads a timestamp and formats it according to a shared preference.

```tsx title="components/LocalTime.tsx"
import type { ComponentProps, SelectArgs } from '@reduxjs/waypoint'

type Inputs = { zone: string }
type Module = typeof import('./LocalTime')
type State = { preferences: { hour12: boolean } }

export function loader() {
  return { timestamp: Date.now() }
}

export function select(state: State, { loaderData, props }: SelectArgs<Module, Inputs>) {
  const options = { timeZone: props.zone, hour12: state.preferences.hour12 }
  return { time: new Date(loaderData.timestamp).toLocaleTimeString('en-US', options) }
}

export default function LocalTime({ data }: ComponentProps<Module, Inputs>) {
  return <p>{data.time}</p>
}
```

Changing `hour12` reruns the selector against the same timestamp. If you've used React Redux's
`connect()`, this is similar to `mapStateToProps`. The selector handles the relationship between
state and props, and the view just displays the time. Keep `select` synchronous and safe to run on
the server and in the browser.

## Keep errors local

Like `Pending`, an `ErrorBoundary` in the component module receives the caller fields directly and
the URL inputs. Neither needs the loader result.

```tsx
import type { ErrorBoundaryProps } from '@reduxjs/waypoint'

export function ErrorBoundary({ zone, error, retry }: ErrorBoundaryProps<{ zone: string }>) {
  return (
    <p role="alert">
      {zone}: {error.message}
      {retry && <button onClick={retry}>Try again</button>}
    </p>
  )
}
```

A failure loading Tokyo replaces that time with the fallback. The surrounding controls and Paris
time remain available. Waypoint supplies a safe message. When available, `retry` repeats a failed
independent request for all instances sharing it, or refreshes the page for data loaded as part of
the page. See [Pending States and Error Boundaries](./pending-and-errors.md).

## Where should I load data?

| What you need                                              | Where it belongs                                        |
| ---------------------------------------------------------- | ------------------------------------------------------- |
| Display a value the parent already has                     | Pass props to an ordinary React component.              |
| Load data for a URL or share it across nested pages        | Use a [route loader](./data.md).                        |
| Load data wherever a view appears, including after a click | Use a managed component loader.                         |
| Render content that only needs server code                 | Use a [Server Component](./react-server-components.md). |
| Derive a value from existing Redux state                   | Use a selector or React Redux's `useSelector`.          |

A component loader returns a plain record. Put [actions](./actions.md) and route
[middleware](./server.md) on routes. Use route loaders or middleware to control
[redirects and page response metadata](./responses-and-redirects.md).

For a runnable example, try adding and removing cards in the
[product comparison](../../examples/managed-components/README.md).
