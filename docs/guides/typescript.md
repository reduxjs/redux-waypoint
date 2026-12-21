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

## Generate the application types

The application preset makes `Route` and `Component` available without imports. If you override
`compilerOptions.types`, keep `"@reduxjs/waypoint/authoring"` in that list.

How does TypeScript know which loader goes with `Route.Props`? Run this command from the directory
with your Vite configuration.

```sh
pnpm exec waypoint typegen
```

The CLI comes with `@reduxjs/waypoint-vite`. It finds your routes and managed components using the
same configuration as the dev server. It writes one file, `waypoint.d.ts`, in the Vite root. That
file ties each module's namespace to its own exports. The `*.ts` pattern above already includes it.
If you list directories individually, add `"waypoint.d.ts"` to the application project's `include`.

Commit the file with your app. Anyone who checks out the project can open a route in their editor or
run `tsc -b` without starting a server. You don't need `rootDirs` or a declaration next to each
route. The generated type imports keep the source extensions so TypeScript can tell
`routes/todos.tsx` apart from a `routes/todos.ts` helper. Both Bundler and NodeNext accept these
type-only references without enabling `allowImportingTsExtensions`.

### When should I regenerate?

The planned Vite integration will update the file as you work in the development server. You can
always run `pnpm exec waypoint typegen` yourself. Run it when you change which modules Waypoint
knows about or how it refers to them.

- Add, remove, or move a route module or managed component. This includes turning an ordinary
  component into a managed one by adding a loader.
- Add, change, or remove a [`routeId`](./parent-route-data.md). Restart a running dev server so it
  uses the new ID too.
- Add or remove an `Inputs` re-export such as `export type { Inputs } from './shared'`. This also
  applies to a local export list like `export type { Inputs }`.

**Changing the data doesn't require another run.** For an existing module, TypeScript sees a new
action, a different loader result, or a new selector immediately. You can add, edit, or remove a
directly exported `type Inputs` or `interface Inputs` on a managed component. Editing the fields of
a re-exported type in `shared.ts` works immediately too.

In CI, run this before starting a server or generating anything. It fails if the file is missing or
out of date and leaves the working tree alone.

```sh
pnpm exec waypoint typegen --check
```

## Annotate a module before running the dev server

Suppose you're writing a route before you've added it to `routes.ts`. The preset's fallback types
already describe request arguments like `Route.LoaderArgs`, `Route.ActionArgs`, and
`Route.MiddlewareArgs`. Use `Route.Middleware` for the whole middleware function.

Until the file has a generated namespace, TypeScript doesn't know what the loader returns or which
actions the route exports. To work on a loader and its view together, pass the loader's type
locally.

```tsx title="welcome.tsx"
export function loader({ search }: Route.LoaderArgs) {
  return { name: typeof search.name === 'string' ? search.name : 'visitor' }
}

export default function Welcome({ data }: Route.Props<typeof loader>) {
  return <h1>Welcome, {data.name}!</h1>
}
```

Use `Route.SelectArgs<typeof loader>` in a selector. If the view also needs the selector result or
actions, you can give it the relevant exports together. For example, in a route that exports
`loader`, `select`, and `actions`, use
`type PageProps = Route.Props<{ loader: typeof loader; select: typeof select; actions: typeof actions }>`.

For a managed component, use `Component.LoaderArgs<Inputs>` to tell the loader about the caller's
fields. Both `Component.SelectArgs<typeof loader>` and `Component.Props<typeof loader>` can infer
those fields from the loader. The loader and selector get them under `props`. The view receives them
directly.

Once you've added the route or component, run `pnpm exec waypoint typegen`. You can drop the local
type arguments. If you keep them, the generated types still use the module's current exports.
[`Route.Action<'rename'>`](./type-inference.md#pass-an-action-to-a-child) and named ancestor lookups
need the generated declarations.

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
| `waypoint.d.ts`                              | Application, for the generated route and component types                                        |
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

Use `Route.LoaderArgs` for a route and `Component.LoaderArgs` for a managed component. See
[Type Inference](./type-inference.md) for connecting a loader, selector, and action to a view
without repeating their result types.
