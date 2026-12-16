# @reduxjs/waypoint-vite 🧭

The Redux Waypoint plugin for Vite builds the server and browser parts of your application.

Add the plugin to `vite.config.ts`.

```ts
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [waypoint()],
})
```

Create `routes.ts` at the Vite project root. Waypoint reads the named `routes` export automatically.

```ts
import { defineRoutes, index, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([index('./routes/todos.tsx'), route('todos/:id', './routes/todo.tsx')])
```

You can use `routes.js` for JavaScript. If neither file exists, Waypoint discovers pages and layouts
in `routes/`. To override discovery, pass a manifest with `waypoint({ routes })` or select file-based
routing with `waypoint({ routesDir: 'pages' })`.
