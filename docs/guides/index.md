---
title: Guides
description: >-
  Find practical guides to routing, loading data, handling forms, rendering React components, and
  deploying a Redux Waypoint app.
---

Use these guides to add a feature to an existing Waypoint app. If you're starting from an empty
directory, [install Waypoint](../getting-started/installation.md) first.

For a component that fetches data when it appears, start with [Managed Components](./components.md).
For data tied to a URL, start with [Loaders and Selectors](./data.md).

## Routing

| Guide                                                     | What you can do                                             |
| --------------------------------------------------------- | ----------------------------------------------------------- |
| [Routing](./routing.md)                                   | Map URLs to pages and nest them in shared layouts           |
| [File-Based Routing](./file-based-routing.md)             | Define routes with directories and filenames                |
| [API Routes](./api-routes.md)                             | Serve JSON, feeds, and downloads directly from a loader     |
| [Navigation and Links](./navigation.md)                   | Link to another page, update history, and control scrolling |
| [Route Parameters and Search Parameters](./parameters.md) | Check URL inputs and submit a search                        |

## Loading and Updating Data

| Guide                                                 | What you can do                                              |
| ----------------------------------------------------- | ------------------------------------------------------------ |
| [Loaders and Selectors](./data.md)                    | Read data on the server and choose what the view displays    |
| [Actions](./actions.md)                               | Make a change and handle the reply                           |
| [Forms and Validation](./forms-and-validation.md)     | Display errors and preserve edits with or without JavaScript |
| [Revalidation](./revalidation.md)                     | Refresh the current page after a change or on demand         |
| [Accessing Parent Route Data](./parent-route-data.md) | Reuse a layout's data in a child page                        |
| [Streaming and Suspense](./streaming.md)              | Show part of a page while slower data loads                  |

## Components and Rendering

| Guide                                                          | What you can do                                    |
| -------------------------------------------------------------- | -------------------------------------------------- |
| [Managed Components](./components.md)                          | Load data from caller props without navigating     |
| [React Server Components](./react-server-components.md)        | Combine server-only views and interactive controls |
| [Pending States and Error Boundaries](./pending-and-errors.md) | Place loading messages and retry controls          |

## Server

| Guide                                                   | What you can do                                                          |
| ------------------------------------------------------- | ------------------------------------------------------------------------ |
| [Customizing the Server](./server-entry.md)             | Start shared work, handle requests, and listen for connections           |
| [Middleware](./server.md)                               | Check requests, share context, and report server errors                  |
| [Authentication and Authorization](./authentication.md) | Connect your identity provider and protect private data                  |
| [Responses and Redirects](./responses-and-redirects.md) | Set HTTP status and headers or send a separate response                  |
| [Cookies](./cookies.md)                                 | Read, write, and clear cookies                                           |
| [Document Rendering](./document-rendering.md)           | Choose complete HTML, set document attributes, and supply a script nonce |

## Redux

| Guide                                        | What you can do                                                                      |
| -------------------------------------------- | ------------------------------------------------------------------------------------ |
| [Adding Redux to an Application](./redux.md) | Share a preference across pages and combine it with loader data                      |
| [RTK Query](./rtk-query.md)                  | Load queries on the server, reuse results in the browser, and invalidate cached data |

## TypeScript

| Guide                                       | What you can do                                                            |
| ------------------------------------------- | -------------------------------------------------------------------------- |
| [TypeScript Configuration](./typescript.md) | Set up JSX and separate browser and Node types                             |
| [Type Inference](./type-inference.md)       | Derive props from module exports and check links against registered routes |

## Development and Deployment

| Guide                                                                   | What you can do                                           |
| ----------------------------------------------------------------------- | --------------------------------------------------------- |
| [Testing](./testing.md)                                                 | Test application logic and make requests to a built app   |
| [Production Builds](./deployment.md)                                    | Build the server and client assets and check them locally |
| [Deploying to Node.js](./deploying-to-node.md)                          | Run the standalone server or use the HTTP adapter         |
| [Deploying to Cloudflare Workers](./deploying-to-cloudflare-workers.md) | Package static assets and deploy a Worker                 |

For public exports, see the [API reference](../api/index.md). To run a complete app, choose an
[example](../examples/index.md).
