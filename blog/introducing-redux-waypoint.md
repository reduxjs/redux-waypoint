---
title: Introducing Redux Waypoint 🧭
description: Redux Waypoint is a full-stack React framework that lets routes and components load data on the server and read from your Redux store.
publishedAt: '2026-12-21T15:00:00-05:00'
author: Tim Dorr
---

On behalf of the Redux team, I'm happy to announce [Redux Waypoint 🧭](https://waypoint.reduxjs.org/), a new full-stack React framework built on Redux!

Waypoint handles routing, data fetching and server rendering for React apps. Both routes and individual components can load data on the server and combine it with state from your Redux store.

[Quick Start](https://waypoint.reduxjs.org/docs/getting-started/quick-start/) · [Tutorial](https://waypoint.reduxjs.org/docs/tutorial/) · [GitHub](https://github.com/reduxjs/redux-waypoint)

## Why we built Waypoint

Waypoint started out as `redux-router`, a small library to keep the URL in sync with a Redux store. The more interesting question was how to get the data for that URL into your app.

If I click a link to `/products/123`, the router already knows which product I want. Why wait for a `<Product>` component to render before we start fetching it?

We wanted the same code to handle a click on a link and a direct request to the server. Once we were loading data, rendering React on the server and hydrating the app in the browser, we'd built quite a bit more than a router.

## Routing and data loading

Waypoint supports [config-based and file-based routing](https://waypoint.reduxjs.org/docs/guides/routing/). With either approach, you can export a `loader` from a route module to load data on the server. Waypoint runs the loader when the URL matches the route and passes the result to your component as a `data` prop.

For instance, this blog runs on Waypoint. Here's the [loader](https://github.com/reduxjs/redux-waypoint/blob/v0.9.0/website/app/routes/post.server.tsx) for our [`blog/:slug` route](https://github.com/reduxjs/redux-waypoint/blob/v0.9.0/website/app/routes.ts).

```tsx
export function loader({ params }: LoaderArgs) {
  const post = publishedPosts().find(({ slug }) => slug === params.slug)
  if (!post) return response({ post: null }, { status: 404 })

  return { post }
}
```

We compile our Markdown files when we build the site, so the loader just looks up the post by its slug. The component gets the result as `data.post`. If the post doesn't exist, we can render a “Post not found” page and send back an HTTP 404.

## React Server Components

A [React Server Component](https://waypoint.reduxjs.org/docs/guides/react-server-components/) runs entirely on the server. In Waypoint, you give it a `.server.tsx` extension. That's it.

To add an interactive button to `Article.server.tsx`, import `Button.tsx` and use hooks and event handlers in the button just like you normally would. There's no need to add `"use client"` to the file.

You can even have a `loader` that talks directly to your database and a component that calls `useState()` in the same regular `.tsx` route file. Waypoint's Vite plugin keeps the loader and its server dependencies out of the browser bundle.

## Streaming, Suspense and error boundaries

A Waypoint route can [start rendering a page](https://waypoint.reduxjs.org/docs/guides/streaming/) while it's still waiting on data. Export a `Pending` component to show while the data loads and an `ErrorBoundary` to handle failures.

This uses one of my favorite features of React Server Components. You can pass a Promise from the server to the browser and React Flight, the protocol behind Server Components, will stream the result when it's ready. You can take advantage of that in a loader without writing a Server Component yourself.

```tsx
// routes/activity.tsx
import type { RouteProps } from '@reduxjs/waypoint'

import { getActivity } from './activity.server'

export function loader() {
  return { activity: getActivity() }
}

export function Pending() {
  return <p>Loading activity...</p>
}

export function ErrorBoundary() {
  return <p>Couldn't load recent activity.</p>
}

type Props = RouteProps<typeof import('./activity')>

export default function Activity({ data }: Props) {
  return (
    <ul>
      {data.activity.map((item) => (
        <li key={item.id}>{item.text}</li>
      ))}
    </ul>
  )
}
```

Notice there's no `await` in the loader. It returns immediately with a Promise in the `activity` field. React can render the surrounding layout and show `Pending` as the Suspense fallback for the activity feed. If the request fails, only the feed gets replaced by the error message.

By the time `Activity` renders, `data.activity` is an array. If you'd prefer to wait for the activity before sending the page, make the loader `async` and `await getActivity()`. The component code and the types TypeScript infers for it stay exactly the same.

## Managed Components

A [Managed Component](https://waypoint.reduxjs.org/docs/guides/components/) is a React component with its own server loader, a Redux selector, or both. You can render one anywhere in your app and pass it props just like any other component.

One thing I always liked about React Redux's `connect()` was that I could pass a component an ID and let `mapStateToProps` look up the rest of the data in the store. I wanted that same option when the data lived on a server.

For example, you can render `<Reviews bookId={42} />` anywhere you have a book ID. Here's a simplified version of [the component on our homepage](https://github.com/reduxjs/redux-waypoint/blob/v0.9.0/website/app/components/rendering/Reviews.tsx).

```tsx
// components/Reviews.tsx
type Inputs = { bookId: number }
type Module = typeof import('./Reviews')

export function loader({ props }: ComponentLoaderArgs<Inputs>) {
  return { reviews: getReviews(props.bookId) }
}

export function Pending() {
  return <ReviewsSkeleton />
}

export function ErrorBoundary({ retry }: ErrorBoundaryProps<Inputs>) {
  return <ReviewsFailure retry={retry} />
}

export default function Reviews({ data }: ComponentProps<Module, Inputs>) {
  return <ReviewsList reviews={data.reviews} />
}
```

On a book's detail page, `<Reviews>` can load as part of the initial server render. In a dialog, `{open && <Reviews bookId={book.id} />}` loads the reviews the first time you open it. Waypoint calls just the component's loader on the server, without navigating or reloading the page.

You can also export a `select` function. It works a lot like `mapStateToProps`, except you get the loader result in addition to the Redux state and the caller's props. If you keep a “Hide spoilers” preference in Redux, you can filter the reviews in `select`. Toggling the preference updates the list without another request.

## Server actions and forms

A route can export [actions](https://waypoint.reduxjs.org/docs/guides/actions/) to make changes on the server. You can call an action from an event handler or submit a [`<Form>`](https://waypoint.reduxjs.org/docs/guides/forms-and-validation/) that works even before JavaScript loads.

By default, a successful action [refreshes the data](https://waypoint.reduxjs.org/docs/guides/revalidation/) for the current routes and visible Managed Components. For instance, an “Add to cart” button can update the cart on the server without knowing anything about the item count in the header or the subtotal in the sidebar. Both can pick up the change automatically.

## Redux Toolkit and RTK Query

Waypoint sets up a [Redux store](https://waypoint.reduxjs.org/docs/guides/redux/) for you. Each server request gets a fresh store. Waypoint transfers the state to the browser, where the same store sticks around as you navigate from page to page.

You can add your own Redux Toolkit slices, read the current path at `state.waypoint.pathname` and use React Redux's `useSelector` and `useDispatch` hooks as usual.

If you use [RTK Query](https://waypoint.reduxjs.org/docs/guides/rtk-query/), you can register your API with Waypoint and start a query in a route loader on the server. A component calling the corresponding `useQuery` hook with the same arguments in the browser can use the cached result immediately.

How much Redux do you have to write? In our [Storefront tutorial](https://waypoint.reduxjs.org/docs/tutorial/), you get all the way through placing an order before you write your first line of Redux code.

## Using Waypoint with coding agents

I know just about everyone says their framework is “built for agents” these days. For Waypoint, we've focused on making common tasks easy to figure out from a single guide or an existing file in your app.

For instance, here's a request you could give a coding agent.

> Add a panel to the account page that shows my recent orders. Only load them when I open the panel, and let me retry if the request fails.

We've written the [Managed Components guide](https://waypoint.reduxjs.org/docs/guides/components/) so an agent can find all three pieces in one place. It covers loading data when a component first renders, showing a loading state and wiring up a retry button.

We've also been pretty deliberate about using the same conventions across the framework. An agent can look at a route in your app and reuse the `loader`, `Pending` and `ErrorBoundary` patterns in a component. And we [typecheck the TypeScript examples in our docs](https://github.com/reduxjs/redux-waypoint/tree/v0.9.0/tools/docs-typecheck) in CI so they keep up with the APIs.

## Getting started

[0.9.0](https://github.com/reduxjs/redux-waypoint/releases/tag/v0.9.0) is our first release. We think we're pretty close to 1.0. One thing we'd still like to improve is [TypeScript support for routes and Managed Components](https://github.com/reduxjs/redux-waypoint/issues/124), so you can get the same type checking with fewer annotations.

The [Quick Start](https://waypoint.reduxjs.org/docs/getting-started/quick-start/) walks you through building a two-page todo app in about 5 to 10 minutes. For a more involved example, the [Storefront tutorial](https://waypoint.reduxjs.org/docs/tutorial/) covers everything from displaying a product catalog to checking out.

Give Waypoint a try and [let us know what you think](https://github.com/reduxjs/redux-waypoint/discussions)! I'm particularly interested in hearing about code you found yourself writing that you thought Waypoint ought to handle for you.
