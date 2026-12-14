---
title: Installation
sidebar:
  order: 2
---

Set up a React application with one page at `/`, then run it in development and serve a production build.
The [Quick Start](./quick-start.md) picks up from this project.

## Create the project

Use Node.js 24.20 or newer in the 24.x line, or Node.js 26 or later. These instructions use pnpm 12.
Start in the directory where you keep your projects.

```sh
mkdir waypoint-todos
cd waypoint-todos
mkdir routes
```

Create `package.json` in `waypoint-todos`. The scripts let you run Vite in development, check your
TypeScript, and build and serve the app.

```json title="package.json"
{
  "name": "waypoint-todos",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite",
    "typecheck": "tsc -b",
    "build": "vite build",
    "start": "waypoint-server"
  }
}
```

## Install the packages

Run the rest of the commands from `waypoint-todos`.

```sh
pnpm add react@19 react-dom@19 @reduxjs/toolkit@2 react-redux@9
pnpm add @reduxjs/waypoint @reduxjs/waypoint-server
pnpm add -D @reduxjs/waypoint-vite vite@8 @vitejs/plugin-rsc@0.5
pnpm add -D typescript@7 @types/node@24
pnpm add -D @types/react@19 @types/react-dom@19
```

- `@reduxjs/waypoint` provides the routing APIs and TypeScript presets. It uses Redux Toolkit and React
  Redux to manage state for you. You can leave the default store in place.
- `@reduxjs/waypoint-vite` connects Waypoint to Vite. It configures `@vitejs/plugin-rsc` and builds the
  server and browser parts of your app.
- `@reduxjs/waypoint-server` provides the `waypoint-server` command for running the production build.
  It installs the `@reduxjs/waypoint-node` HTTP adapter as a dependency.

## Connect a URL to a page

Create `vite.config.ts` in the project root. Use `defineRoutes` to tell Waypoint which files render
which URLs. The top-level `index` route handles `/`.

```ts title="vite.config.ts" group="first-page"
import { defineRoutes, index } from '@reduxjs/waypoint'
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

const routes = defineRoutes([index('./routes/home.tsx')])

export default defineConfig({
  plugins: [waypoint({ routes })],
})
```

Create `routes/home.tsx`. The component you export as the default renders the page.

```tsx title="routes/home.tsx" group="first-page"
export default function Home() {
  return <h1>Hello, Waypoint!</h1>
}
```

Waypoint supplies the HTML document and starts React in the browser. You can go straight from the
route to the component without writing an `index.html` or a client entry file.

## Configure TypeScript

Create two configuration files in the project root. The first checks the React code with browser types.
It references the second project so your routes can import typed functions from server files.

```json title="tsconfig.json"
{
  "extends": "@reduxjs/waypoint/tsconfig.json",
  "include": ["routes"],
  "references": [{ "path": "./tsconfig.node.json" }]
}
```

The Node project checks the Vite config and any `.server.ts` files you add at the project root. It writes
their type declarations to a local cache. Running `tsc -b` checks both projects in the right order.

```json title="tsconfig.node.json"
{
  "extends": "@reduxjs/waypoint/tsconfig.node.json",
  "compilerOptions": {
    "outDir": "./node_modules/.cache/node-types"
  },
  "include": ["vite.config.ts", "*.server.ts"]
}
```

## Start development

Check that your project has these files.

```text
waypoint-todos/
  routes/
    home.tsx
  package.json
  pnpm-lock.yaml
  tsconfig.json
  tsconfig.node.json
  vite.config.ts
```

Check the types, then start the development server.

```sh
pnpm typecheck
pnpm dev
```

Open the local URL Vite prints, usually `http://localhost:5173/`. You should see **Hello, Waypoint!**
Change the heading in `routes/home.tsx` and save to see the page update.

You can [start building the todo app](./quick-start.md) now or try the production build first.

## Run the production build

Stop the development server with Ctrl+C, then run these commands.

```sh
pnpm build
pnpm start
```

Open `http://127.0.0.1:3000/`. You should see the same page. The server loads `dist/server.mjs` and
serves assets from `dist/client/`. Keep the entire `dist/` directory together. Rebuild after editing the
source to see those changes in production.
