---
title: Installation
sidebar:
  order: 2
---

The [Quick Start](./quick-start.md) begins with a Waypoint app that has a single page
at `/`. Let's set up that project and make sure you can edit the page and see the
change in your browser.

## Create the project

You'll need pnpm 12 and either Node.js 24.20 or newer in the 24.x line, or Node.js 26
or later. Check your versions with `pnpm --version` and `node --version`.

Open a terminal in the directory where you keep your projects and run the following commands.

```sh
mkdir waypoint-todos
cd waypoint-todos
mkdir routes
```

We'll call `waypoint-todos` the **project root**. Run the rest of the commands from there.
The `routes` directory is where we'll put our page components.

Create `package.json` in `waypoint-todos`. The `dev` and `build` scripts both use Vite.
One starts a server that watches for edits while we work. The other builds a copy of
the app we can deploy.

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

Along with React and React DOM, we'll install the two Redux packages Waypoint uses
internally. Redux Toolkit creates a store for our application state, and React Redux
makes it available to components. Waypoint sets both up for us.

```sh
pnpm add react@19 react-dom@19 @reduxjs/toolkit@2 react-redux@9
pnpm add @reduxjs/waypoint @reduxjs/waypoint-server
```

The routing functions, React components and TypeScript presets come from `@reduxjs/waypoint`. The
`@reduxjs/waypoint-server` package provides the `waypoint-server` command in the `start`
script. It depends on `@reduxjs/waypoint-node`, so pnpm installs the Node.js HTTP adapter
for us.

Now add the tools we'll use to develop and build the app. The `-D` flag records these as
development dependencies in `package.json`.

```sh
pnpm add -D @reduxjs/waypoint-vite vite@8 @vitejs/plugin-rsc@0.5
pnpm add -D typescript@7 @types/node@24
pnpm add -D @types/react@19 @types/react-dom@19
```

## Connect a URL to a page

Create `routes/home.tsx`. For now, all we need is a component with some text we'll recognize
in the browser.

```tsx title="routes/home.tsx" group="first-page"
export default function Home() {
  return <h1>Hello, Waypoint!</h1>
}
```

We'd like to see `Home` when we visit `/`. The filename is up to us, so we need to tell
Waypoint where to find it. We'll do that in `vite.config.ts` in the project root.

```ts title="vite.config.ts" group="first-page"
import { defineRoutes, index } from '@reduxjs/waypoint'
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

const routes = defineRoutes([index('./routes/home.tsx')])

export default defineConfig({
  plugins: [waypoint({ routes })],
})
```

The line with `defineRoutes` is our whole route configuration. At the top level, `index`
means “show this page at `/`”. Waypoint looks for the default export of `routes/home.tsx`
and finds the `Home` component we just wrote. If we renamed the file, we'd change that
one entry and the URL would stay the same.

If you've set up React with Vite before, you may be looking for `index.html` or the file
where you call `createRoot`. The plugin from `@reduxjs/waypoint-vite` supplies the code
that renders the document on the server and starts React in the browser. It configures
`@vitejs/plugin-rsc` for us too. All it needs here is the list of routes we passed to
`waypoint({ routes })`.

## Configure TypeScript

You can use `window` in a click handler because it runs in the browser. Use it in
`vite.config.ts` and you'll get an error as soon as Vite tries to run the file in Node.js.
We'd like TypeScript to spot that mistake while we're editing.

Waypoint ships a TypeScript preset for each environment. Create `tsconfig.json` in the
project root for the React code in `routes/`.

```json title="tsconfig.json"
{
  "extends": "@reduxjs/waypoint/tsconfig.json",
  "include": ["routes"],
  "references": [{ "path": "./tsconfig.node.json" }]
}
```

The `references` entry points to our second project. Create `tsconfig.node.json` beside
the first file. This one checks `vite.config.ts` and any server helpers we put in files
ending in `.server.ts` at the project root.

```json title="tsconfig.node.json"
{
  "extends": "@reduxjs/waypoint/tsconfig.node.json",
  "compilerOptions": {
    "outDir": "./node_modules/.cache/node-types"
  },
  "include": ["vite.config.ts", "*.server.ts"]
}
```

When we run `pnpm typecheck`, the `tsc -b` command follows the reference and checks the
Node project first. It writes type declarations to the cache directory in `outDir`.
That way, when a route imports a function from a server file, TypeScript knows what
the function returns. It can still flag a reference to a Node.js global like `process`
in our React code.

## Start development

Your project should now have these files. pnpm created `pnpm-lock.yaml` when you installed
the packages.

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

Let's check our work and start Vite.

```sh
pnpm typecheck
pnpm dev
```

It's normal for the type check to finish quietly. Vite will print a local URL, usually
`http://localhost:5173/`. Open that address. You should see “Hello, Waypoint!”

Leave Vite running and change the heading in `routes/home.tsx` to “My todos”. Save the file
and watch the browser. If the new heading appears, you're ready for the
[Quick Start](./quick-start.md).

## Run the production build

This part is optional. If you're curious how the app runs without the Vite development
server, stop it with Ctrl+C and run these commands from `waypoint-todos`.

```sh
pnpm build
pnpm start
```

Open `http://127.0.0.1:3000/`. You should see the same heading. This time the standalone
server is running the code Vite built in `dist/`. It loads `dist/server.mjs` and serves
browser assets from `dist/client/`, so keep the whole `dist/` directory together.

If you edit `routes/home.tsx` now, you'll need to run `pnpm build` again and restart
the server to see your changes. Stop the server with Ctrl+C when you're ready to
[add the todo list](./quick-start.md).
