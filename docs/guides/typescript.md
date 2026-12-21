---
title: TypeScript Configuration
description: >-
  Configure separate TypeScript projects for React and Node.js so views can use server types while
  Node globals stay in server code.
---

Waypoint provides two TypeScript presets. Use the application preset for React views and the Node
preset for build configuration and server helpers. A project reference lets views use the types of
server functions without giving browser code access to Node globals.

## Configure the application

```json title="tsconfig.json"
{
  "extends": "@reduxjs/waypoint/tsconfig.json",
  "compilerOptions": {
    "jsxImportSource": "@reduxjs/waypoint",
    "noUncheckedIndexedAccess": true
  },
  "include": ["routes", "components", "*.tsx", "*.ts"],
  "exclude": ["vite.config.ts", "routes.ts", "**/*.server.ts"],
  "references": [{ "path": "./tsconfig.node.json" }]
}
```

The application preset enables strict checking, the React JSX transform, bundler module resolution,
and DOM types. Vite produces the JavaScript. TypeScript only checks this project.

Set `jsxImportSource` when using [managed components](./components.md). This tells TypeScript to
check JSX against the inputs you declared for callers. For example, a caller passes `zone` to
`LocalTime` even though the component also receives `data` and `loaderData`. If your editor asks you
to pass these props, check which project includes the file containing the JSX.

## Annotate a module before running the dev server

The application preset includes `Route` and `Component` in every file. If you override
`compilerOptions.types`, keep `"@reduxjs/waypoint/authoring"` in that list.

Use `Route.LoaderArgs`, `Route.ActionArgs`, and `Route.MiddlewareArgs` for request arguments.
`Route.Middleware` types the whole middleware function. For a loader-only route, pass
`typeof loader` to `Route.Props` to infer its data without importing the module. In a selector,
`Route.SelectArgs<typeof loader>` keeps deferred fields as promises. When a selector or actions also
contribute to the view, pass the local exports together, as in
`Route.Props<{ loader: typeof loader; select: typeof select; actions: typeof actions }>`.

Once `waypoint.d.ts` includes your module, you can leave those annotations in place. For example, if
you add a selector, `Route.Props<typeof loader>` gets its `data` from the selector and `loaderData`
from the loader.

For a managed component, declare caller fields with `export type Inputs` or
`export interface Inputs`. Use `Component.LoaderArgs<Inputs>` in the loader.
`Component.SelectArgs<typeof loader>` and `Component.Props<typeof loader>` infer those same inputs.
The loader and selector receive them under `props`. The view receives them directly, so a view with
a `productId` input destructures `{ productId, data }`. A component with no caller fields can omit
`Inputs` and use `Component.LoaderArgs`.

Run `waypoint typegen` from the directory with your Vite configuration and commit the resulting
`waypoint.d.ts`. The generated type imports keep the source extensions, so `routes/todos.tsx` can
sit beside a `routes/todos.ts` helper. Both Bundler and NodeNext accept these type-only references
without enabling `allowImportingTsExtensions`.

Once a managed component has a generated namespace, you can add, edit, or remove a directly exported
`Inputs` type or interface without regenerating. If you use an export list such as
`export type { Inputs } from './shared'`, run `waypoint typegen` when you add or remove that export
list. Edits to the shared type's fields take effect immediately. Use `waypoint typegen --check` to
check the file without changing it.

## Server and browser types

Give Node files their own project. Install `@types/node` as a development dependency if your app
doesn't have it yet.

```json title="tsconfig.node.json"
{
  "extends": "@reduxjs/waypoint/tsconfig.node.json",
  "compilerOptions": {
    "jsxImportSource": "@reduxjs/waypoint",
    "outDir": "./node_modules/.cache/node-types"
  },
  "include": ["vite.config.ts", "routes.ts", "register.d.ts", "**/*.server.ts"]
}
```

The Node preset enables project references with `composite` and emits declarations only. The
application consumes those declarations. Keep the output outside the source directories.

| File                                         | Which project checks it?                                                                        |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| `routes.ts`, `vite.config.ts`                | Node, including their local dependencies                                                        |
| `middleware.server.ts`, `database.server.ts` | Node, with Node globals and no DOM library                                                      |
| `routes/book.tsx`, `components/Cover.tsx`    | Application, including colocated loaders                                                        |
| `routes/article.server.tsx`                  | Application, because it can compose interactive JSX                                             |
| `register.d.ts`                              | Both, if you opt into [route registration](./type-inference.md#check-links-against-your-routes) |

Adjust the include lists for your layout. Every file imported into a composite project must belong
to that project or a referenced project. For example, if `middleware.server.ts` imports a shared
`session.ts`, include `session.ts` in the Node project too.

## Use a Node API from a loader

A loader in a route module runs on the server even though TypeScript checks the file with the
application project. Move code that needs Node globals into a server helper.

```ts title="version.server.ts" group="version"
export function releaseName() {
  return process.env.RELEASE_NAME ?? 'development'
}
```

Add a loader to the route that displays the release name.

```tsx title="about.tsx" group="version"
import { releaseName } from './version.server'

export function loader() {
  return { release: releaseName() }
}
```

The Vite plugin separates server code from interactive views. The TypeScript projects control the
globals you can use while writing that code. Only return public values from the loader.

Run both projects together from the app root.

```sh
pnpm exec tsc -b
```

Build mode emits the Node declarations before checking the application. If a Node-only file starts
seeing browser globals, check its include patterns and imports before changing `lib` or `types` for
the whole project.

## Type loader arguments

Use `LoaderArgs` for a route and `ComponentLoaderArgs<Inputs>` for a managed component. See
[Type Inference](./type-inference.md) for connecting a loader, selector, and action to a view
without repeating their result types.
