# Redux Waypoint 🧭 Vite integration

Install `@reduxjs/waypoint` and its peers (`@reduxjs/toolkit`, React, React DOM, React Redux, and React types) in the application and `@reduxjs/waypoint-vite`, Vite, and `@vitejs/plugin-rsc` as development dependencies. The plugin discovers routes in the application's `routes/` directory.

```ts
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

export default defineConfig({ plugins: [waypoint()] })
```

A root `layout.tsx` wraps the application. A nested `projects/layout.tsx` owns `/projects` and stays mounted for its children. An `index.tsx` renders at its directory's URL. For example, `projects/[projectId]/index.tsx` matches `/projects/42`, and `projects/[projectId]/edit.tsx` matches `/projects/42/edit`. If the parameter directory has no layout, those two pages are siblings under the projects layout. Relative navigation follows the resulting route tree.

Discovery recognizes `.tsx` and `.jsx` modules. Use ordinary filenames for static segments and a whole `[name]` directory for a named parameter. Discovery applies the same destination checks as `defineRoutes()`. For example, `[id]/edit.tsx` and `[name]/edit.tsx` conflict because they match the same URLs with equal specificity. Dots, groups, splats, optional segments, and URL escape syntax are outside the filename grammar. Files with a `.server.`, `.client.`, or `.schema.` marker are companions. Discovery skips them along with hidden entries, symbolic links inside the tree, and `node_modules`.

Use `waypoint({ routesDir: './app/pages' })` for a different directory beneath the Vite root. The resolved directory must stay beneath the Vite root and separate from Vite's public directory, including when either path contains symbolic links. An empty or missing route directory matches no destinations. Vite handles module edits normally and restarts its rendering environments when route files are added, removed, or renamed. Production requests use the manifest and imports written at build time.

For an explicit route tree, pass `waypoint({ routes })` with a `defineRoutes(...)` manifest. Module filenames resolve from the Vite root in either mode. Explicit configuration can register a `.server.tsx` route directly.

An application with its own Redux reducers or middleware can pass `store: './store.ts'`. That shared module default-exports a factory created with Waypoint's `defineStore`. Waypoint creates the request store before running the matched loaders. The first presented route or fallback supplies the initial snapshot for SSR and hydration. Each later route hydrates with the snapshot used to render its HTML.

As more routes become ready, Waypoint sends changed reducer slices to the live Redux store. A browser action that changes a slice takes ownership of it for the rest of the initial document. Other slices continue receiving server updates until the server finishes rendering.

After hydration, `Link`, `useNavigate()`, and history traversals request same-origin destinations through Flight. The server matches the URL and runs the matched loaders together. The current page stays interactive until the outermost destination route has a presentation. Descendants stream independently. A client layout can omit a pending child, and rendering that child uses the closest Suspense fallback, including a module’s named `Pending`. A matching layout keeps its local React state. Changing a route’s own path parameters starts a new instance.

At commit, Waypoint updates the URL and dispatches one Redux action with the destination route and the application slices that changed from the request store’s initial values. A loader-written slice wins a conflict with edits made while loading. Every other slice keeps its live browser value. After commit, deferred loader dispatches continue to update untouched slices until the destination’s content stream finishes. A local change after commit claims that slice for the remainder of the stream, including when the user undoes the edit. Waypoint compares net values by slice identity. Assigning the same value carries no separate write intent. A superseded request cannot commit, and the previous destination’s stream is cancelled when its replacement takes over.

Back and Forward revisit the existing entry and restore its scroll position. New destinations start at the top. Browsers that support a cancellable precommit keep the current address until the new layout is ready. With `popstate`, the browser moves the address first, and Waypoint exposes the pending traversal until the store and content commit together.

Fragments, downloads, explicit targets, external destinations and modified clicks retain ordinary anchor behavior. An application-provided `onClick` runs first and can prevent navigation. Same-origin redirects commit the final URL. When the destination requires a document, the browser follows the original URL and its redirects.

A client-capable route hydrates with its server-selected `data`, then runs its own `select` against the live store and decoded `loaderData`. Redux actions and settlement of required Promises can update its props. Each mounted route subscribes independently. Waypoint compares the selected record's own fields with `Object.is`, so returning a new record with the same field values preserves the component's props.

If a selection adds pending fields while still returning all its displayed values, the view keeps its last complete projection. Switching to an unavailable value suspends the route. React shows the closest Suspense fallback, including a layout’s own `<Suspense>` around its children or a client-capable module’s named `Pending`. If the layout stops rendering the child, it can reveal immediately while the child’s work is still pending.

A rejected required field or a thrown selector uses the nearest client-capable `Error`. While the error is visible, a Redux action can select different data. Explicit Server Components and routes replaced by a server loader failure keep their server presentations.

Loader fields sent to client components must be public and representable by Flight. For example, copy a database `Buffer` to a `Uint8Array` when returning it as a binary field.

Register a client-capable route's `.tsx` file normally. Its `loader` runs in RSC. SSR and the browser receive its ordinary component, selector, and boundaries. An explicit `.server.tsx` route renders as a Server Component, so a layout can receive its result through `children`. Server helpers ending in `.server.ts` can be imported by loaders. Browser imports of server-only modules and Node built-ins produce build errors.

Use `vite` for development. When Vite reports a server-only module edit, Waypoint revalidates the current route in place. Mounted client components keep their state, including unsaved form fields.

Use `vite build` for production. The build writes an ESM Fetch handler at `dist/server.mjs` and public assets under `dist/client/`. Deploy the whole build directory and run `waypoint-server` from the application root (set `WAYPOINT_OUT_DIR` for a custom `build.outDir`), or host the Fetch handler and public assets separately. With a custom CDN or asset base URL, mount the client files at that URL.

The split follows references between module-level bindings. Initializers and imports used only by a loader or input schema stay on the server. Shared bindings are available on both sides and must be safe to run in both environments. Unclaimed initializers and explicit side-effect imports run with the module. Keep work that needs the request inside the loader.

Local export aliases and explicit named re-exports are supported. Declare the loader as a function, an arrow function, or a static alias. Put factory calls and conditional choices inside the function. Forward an imported loader from a `.server` module or forward the `loader` of another registered route. The plugin rejects wildcard re-exports, top-level destructuring, module-level mutations and standalone executable statements, direct `eval`, and client exports that depend on the loader itself. Browser build maps keep source positions and omit embedded source files to avoid publishing loader bodies. The dev server omits inline source maps for split routes.

Forward a `params` or `search` schema from a `.server` module, a browser-safe `.schema` companion, or either schema export of another registered route. Ordinary modules are loaded as a whole in development, so forwarding from an unsplit module could bring its validator into the browser through an unrelated export. A client that imports a `.schema` companion for its own validation opts into loading that module and its initializers. Put general helpers in a separate module if the client needs them independently. Keep private implementations in a route or a `.server` module.

Within the declaring route, components and selectors consume the parsed inputs. Referencing the route's schema through another local name or namespace member has the same restriction as referencing it directly. Forward a named binding or a statically named namespace member so the build can identify the schema. A named import or static namespace read of a different helper is fine. Passing around the whole namespace can expose the schema too. Schema factories and utilities used by both projections must be browser-safe.

A delivery owns its loader work until the response body completes, fails, or is canceled. Committing a new browser destination retires the previous Flight decoder or fetch and its Redux updates. The browser controls the original HTML download and can continue parsing inline chunks after that handoff.

For navigation, only the browser can tell whether a client layout renders its children. A pending field in an omitted child can therefore keep the current Flight response open until it settles or the request is aborted. Hosts that need a time limit can supply a deadline through the Fetch request's signal. Loaders should pass `request.signal` to their upstream reads.

## Managed reusable components

Place a JSX or TSX file under the application's `components/` directory and export a default component plus a named `loader`, `select`, `Pending`, or `Error`. Import it by its normal filename. Waypoint scans nested directories, skips symlinks within the tree and skips server, client and schema companion files. Ordinary components without these exports use the normal React build. Route modules continue to use their route bindings.

Set `"jsxImportSource": "@reduxjs/waypoint"` in the application's TypeScript config alongside `"jsx": "react-jsx"`. Both JSX runtimes delegate to React. Their types recognize `ComponentProps<Module, Inputs>`, so JSX callers supply the declared inputs and the implementation gets required `data` and `loaderData`. The loader receives those inputs as `props` through `LoaderArgs<Module, AppStore, Inputs>`, and the selector through `SelectArgs<Module, Inputs>`. Components receive the matched URL's raw params and search. Pass a route's parsed values explicitly when needed.

Caller inputs accept strings, booleans, finite numbers, null, dense arrays and plain objects. Omit optional fields or pass `undefined` where the declared prop type allows it. Waypoint drops undefined object fields, including nested ones, and delivers `-0` as `0`. Array entries must be defined. Pass dates as strings and leave functions out of caller inputs. Waypoint checks prototypes, cycles and non-finite numbers at runtime.

Within a request, the module filename and these normalized values identify the loader work. Object key order is insignificant. Each rendered position gets its own selection, React state and optional Suspense fallback. Loader and selection failures render the component's Error or a safe inline message at that position. After hydration, a failed selection can recover when its inputs or Redux state change.

On a document request, SSR discovers managed components as it renders their parents. Hydration uses each component's position to find its server result. On client navigation, SSR reads a private copy of the destination's Flight stream and runs the loaders for components it encounters inside client-capable parents. Explicit Server Components can reach their children directly in RSC. Both use the destination request's store, cancellation signal, and loader cache. The browser receives Flight as soon as the shell is ready.

A persistent layout in the browser can render its children in a different order from a fresh server render. During navigation, each occurrence looks up its result by module and caller inputs within that destination. React uses the mounted position and caller inputs to preserve local state or start a new instance. Leaving the destination retires its component results and streamed Redux updates.

Discovery uses the request's Redux state and each component's initial local state. It can run a loader for a child that the browser ultimately omits. If browser state reveals loader inputs the server never rendered for this destination, the component shows its local error once discovery finishes. Select-only components can use the live browser store. The browser never sends a module name or caller props to ask the server to run a loader.
