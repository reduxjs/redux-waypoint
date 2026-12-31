# Checking documentation examples

Run `pnpm docs:typecheck` from the repository root after `pnpm install`. It rebuilds the local Waypoint packages and
checks `.md` files recursively under `docs/`. A missing directory or a tree without TypeScript examples succeeds.
`pnpm check` runs the same checker through `pnpm typecheck`, including in CI.

To check a smaller directory, pass its path, for example
`pnpm docs:typecheck packages/waypoint/test/fixtures/docs-typecheck/valid`. Diagnostics point to the Markdown page,
line and column and include the example filename and TypeScript error code. The command exits with a nonzero status on
errors. It never runs the example code.

## Writing examples

Each `ts`, `typescript` or `tsx` fence starts a separate example. Reuse names freely across examples. Other languages,
indented code and fences inside a Markdown example are ignored. Starlight options like line highlights can stay in place.

````md
```ts
const value: string = 'hello'
```

```tsx title="products.tsx" {2} showLineNumbers
export default function Products() {
  return <h1>Products</h1>
}
```
````

Use `title` to name a file. Use a relative path with forward slashes, a matching `.ts` or `.tsx` extension and no
`..` or `node_modules` segments. An unnamed fence or a plain caption without dots or slashes gets `example.ts` or
`example.tsx`.

- **Application** files have DOM types and no Node globals. This is the default for all views, including
  `.server.tsx` Server Components, so they can render interactive components. Put code that needs Node globals in
  a separate `.server.ts` module and import it from the view.
- **Node** files have Node globals and no DOM. Use `.server.ts` for server helpers. The root files `routes.ts`, `server.ts`, and
  `vite.config.ts` also use this environment.

Both projects set `jsxImportSource` to `@reduxjs/waypoint`. When rendering a managed component, pass the inputs
declared in the exported `Inputs` type or interface. Waypoint supplies `params`, `search`, `data` and `loaderData`.

### Related files and hidden setup

Give related fences the same `group` on one page. Each file in the group needs a distinct name. Use ordinary
relative imports between files. Put supporting fences inside a `<!-- typecheck` comment to keep them off the rendered
page. Put the opening and closing comment markers on their own lines.

````md
<!-- typecheck
```ts group="products" title="catalog.server.ts"
export declare function listProducts(): Promise<{ id: string; name: string }[]>
```
-->

```tsx title="products.tsx" group="products" route
import { listProducts } from './catalog.server'

export async function loader() {
  return { products: await listProducts() }
}
```

Add the view to the same file.

```tsx title="products.tsx" group="products" append
export default function Products({ data }: Route.Props) {
  return (
    <ul>
      {data.products.map((product) => (
        <li key={product.id}>{product.name}</li>
      ))}
    </ul>
  )
}
```
````

Mark a route with `route` or a managed component with `component`. The checker uses Waypoint's
source inspector and declaration generator to write one `waypoint.d.ts` in that example's project.
These flags stand in for the app's route manifest and component directory so even a partial module
can use the types of its exports. Use `route` with a `.api.ts` filename for API routes. That way a
page excerpt that only shows a loader still gets the page types. Leave the flags off to exercise
the preset's fallback types.

Use `append` with the same group and filename for additions to an earlier module. Set the module
kind on the first fence only. Diagnostics still refer to the line in the original fence.

Use `export declare` in a `.ts` file for a checked signature without an implementation. A supporting `.d.ts` file
can also supply ambient declarations within its group and environment. The app presets enable `skipLibCheck`, so
TypeScript checks uses of those declarations but skips semantic checks inside `.d.ts` files.

### Intentional errors and fragments

Use `@ts-expect-error` above a line that should fail. TypeScript reports an unused directive if the line becomes valid.
Reserve `no-check` for incomplete fragments. It excludes the entire fence, even from a group.

````md
```ts
const value = 'hello'
// @ts-expect-error Strings have no toFixed method.
value.toFixed()
```

```ts no-check
const products = await getProducts()
```
````

## How it works

`markdown-it` provides CommonMark fence tokens and source positions. The checker writes a temporary project for each
example under this private workspace's ignored `.artifacts/` directory. A single `tsc -b` builds them all. Separate
projects isolate globals and module augmentations. Application projects reference the declarations emitted by their
Node project, so a type-only import preserves inference without bringing server source into the application program.

Projects extend `@reduxjs/waypoint/tsconfig.json` and `@reduxjs/waypoint/tsconfig.node.json`. The workspace's
`workspace:*` dependencies resolve through the local packages' export maps. The checker removes temporary projects
after success or failure.

The [Redux plugin](https://github.com/reduxjs/redux/tree/master/website/plugins/remark-typescript-tools) and
[Toolkit documentation](https://github.com/reduxjs/redux-toolkit/tree/master/docs/virtual) informed the conventions
for named files and supporting code. Waypoint only needs diagnostics, so the standard compiler CLI handles project
references and package resolution without a website build or an unstable compiler API. No plugin code was copied.

### Storefront excerpts

For a change inside a longer file, use a named fence with `checkpoint="dynamic-routes"` in place of
`group`. Use the chapter's checkpoint slug and a title like `routes/product.tsx`. Each excerpt must
match consecutive lines in that file, ignoring indentation. The checker materializes the checkpoint
with its own CLI-generated declarations and compiles its full TypeScript projects, including the real catalog, alongside the other examples.
A source mismatch points to the fence. Compiler line numbers refer to the full checkpoint file.
