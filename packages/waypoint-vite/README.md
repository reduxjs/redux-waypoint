# Redux Waypoint 🧭 Vite integration

Install `@reduxjs/waypoint-vite`, Vite, and `@vitejs/plugin-rsc` as development dependencies. Pass your `defineRoutes` manifest to the plugin. Route filenames are relative to Vite's root and include the file extension.

```ts
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

import { routes } from './routes'

export default defineConfig({
  plugins: [waypoint({ routes })],
})
```

Route files use ordinary ES module imports. In RSC, `loader` and `select` are callable and the view exports are client references. SSR and the browser receive the view implementation and `select`. Loaders and SSR entries can import `.server.ts` helpers. Browser modules cannot import them or Node built-ins. Render an explicit `.server.tsx` component in RSC and pass the result through a client component's props or children.

The split follows references between module-level bindings. A loader-only initializer and its imports stay on the server. Shared bindings are available on both sides and must be safe to run in both environments. Unclaimed initializers and explicit side-effect imports run with the module. Keep work that needs the request inside the loader.

Local export aliases and explicit named re-exports are supported. Declare the loader as a function, an arrow function, or a static alias. Put factory calls and conditional choices inside the function. Forward an imported loader from a `.server` module or forward the `loader` of another registered route. The plugin rejects wildcard re-exports, top-level destructuring, module-level mutations and standalone executable statements, direct `eval`, and client exports that depend on the loader itself. Browser build maps keep source positions and omit embedded source files to avoid publishing loader bodies. The dev server omits inline source maps for split routes.
