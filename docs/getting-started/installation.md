---
title: Installation
description: >-
  Create a Redux Waypoint project with React, TypeScript, and Vite. Install the packages, configure
  the plugin, and serve your first route.
sidebar:
  order: 2
---

Create a Redux Waypoint app with React, TypeScript, and Vite.

## System requirements

- [Node.js](https://nodejs.org/en/download) 24.20.0 or later in the 24.x series, or 26.0.0 or later
- [pnpm](https://pnpm.io/installation) 12

## Create a project

```sh
mkdir waypoint-todos
cd waypoint-todos
mkdir routes
```

Create `package.json` in the project root (`waypoint-todos`).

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

## Install dependencies

Run the following commands from the project root.

```sh
pnpm add react@19 react-dom@19 @reduxjs/toolkit@2 react-redux@9
pnpm add @reduxjs/waypoint @reduxjs/waypoint-server
pnpm add -D @reduxjs/waypoint-vite vite@8 @vitejs/plugin-rsc@0.5
pnpm add -D typescript@7 @types/node@24
pnpm add -D @types/react@19 @types/react-dom@19
```

## Configure Vite

Create `vite.config.ts` in the project root. The Waypoint plugin configures `@vitejs/plugin-rsc` and
builds the server and browser code for your routes.

```ts title="vite.config.ts" group="first-page"
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [waypoint()],
})
```

## Create a home page

Create `routes.ts` next to `vite.config.ts`. Waypoint automatically reads the `routes` export from
this file.

```ts title="routes.ts" group="first-page"
import { defineRoutes, index } from '@reduxjs/waypoint'

export const routes = defineRoutes([index('./routes/home.tsx')])
```

Create `routes/home.tsx`. The `index` route maps `/` to this file's default export.

```tsx title="routes/home.tsx" group="first-page"
export default function Home() {
  return <h1>Hello, Waypoint!</h1>
}
```

## Configure TypeScript

Create `tsconfig.json` and `tsconfig.node.json` in the project root using Waypoint's
[browser and server presets](../guides/typescript.md#server-and-browser-types).

```json title="tsconfig.json"
{
  "extends": "@reduxjs/waypoint/tsconfig.json",
  "include": ["routes", "waypoint.d.ts"],
  "references": [{ "path": "./tsconfig.node.json" }]
}
```

```json title="tsconfig.node.json"
{
  "extends": "@reduxjs/waypoint/tsconfig.node.json",
  "compilerOptions": {
    "outDir": "./node_modules/.cache/node-types"
  },
  "include": ["vite.config.ts", "routes.ts", "*.server.ts"]
}
```

## Run the development server

Start Vite from `waypoint-todos`.

```sh
pnpm dev
```

Open the URL Vite prints, usually `http://localhost:5173/`. You should see **Hello, Waypoint!**

When Vite starts, Waypoint creates
[`waypoint.d.ts`](../guides/typescript.md#generate-the-application-types) next to `routes.ts` and
keeps it up to date as you work. Commit it with your app so anyone who checks out the project can
run `pnpm typecheck` without starting Vite.

Continue to the [Quick Start](./quick-start.md) to build a todo list in this project.

## Create a production build (optional)

Stop the development server with Ctrl+C. Check the types, build the app, and start the standalone
Node.js server.

```sh
pnpm typecheck
pnpm build
pnpm start
```

Open `http://127.0.0.1:3000/`. For deployment, keep the entire `dist/` directory together. See
[Production Builds](../guides/deployment.md) for hosting options.
