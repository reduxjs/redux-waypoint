---
title: Installation
description: >-
  Create a Redux Waypoint app with npm or pnpm. Start with one page for the Quick Start or try a
  runnable example.
sidebar:
  order: 2
---

Use `@reduxjs/create-waypoint` to set up a React and TypeScript app with Vite. We'll call it
`waypoint-todos` so you can follow along with the [Quick Start](./quick-start.md).

## System requirements

- [Node.js](https://nodejs.org/en/download) 24.20.0 or later in the 24.x series, or 26.0.0 or later
- npm (included with Node.js) or [pnpm](https://pnpm.io/installation) 12

## Create a project

Run the commands for your package manager. Choose **Minimal** when prompted and accept the default
to install dependencies. You can also let the CLI initialize a Git repository.

```sh title="pnpm"
pnpm create @reduxjs/waypoint@latest waypoint-todos
cd waypoint-todos
pnpm dev
```

```sh title="npm"
npm create @reduxjs/waypoint@latest waypoint-todos
cd waypoint-todos
npm run dev
```

Open the URL Vite prints, usually `http://localhost:5173/`. You should see **Hello, Waypoint!**

Try changing the heading in `routes/home.tsx` and saving the file. The page should update in your
browser. You're ready for the [Quick Start](./quick-start.md).

If you'd like to explore a working app instead, choose **Start from an example**. You can pick any
of the [runnable examples](../examples/index.md), including the todo list and the book catalog.

## CLI options

You can skip a question by supplying the answer on the command line. For example, add `--yes` to
accept all the defaults. With npm, put CLI options after `--`.

```sh
npm create @reduxjs/waypoint@latest waypoint-todos -- --yes
```

| Argument                | What it does                                                                                                       |
| ----------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `[directory]`           | Create the app here. Use `.` for the current directory. The directory must be empty apart from an optional `.git`. |
| `-t, --template <name>` | Choose `minimal` or an [example](../examples/index.md) by directory name.                                          |
| `-y, --yes`             | Accept defaults for unanswered questions, including `my-app` and `minimal`.                                        |
| `--no-install`          | Skip installing dependencies. Run `pnpm install` or `npm install` in the project later.                            |
| `--no-git`              | Skip Git initialization. The CLI already skips it inside a repository.                                             |
| `--help`                | Show the options and available template names.                                                                     |
| `--version`             | Print the CLI version.                                                                                             |

## Manual Installation

If you'd like to set up the Minimal app yourself, follow these steps in a new directory. We'll use
pnpm for the manual steps.

### Create the project directory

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

### Install dependencies

Run the following commands from the project root.

```sh
pnpm add react@19 react-dom@19 @reduxjs/toolkit@2 react-redux@9
pnpm add @reduxjs/waypoint @reduxjs/waypoint-server
pnpm add -D @reduxjs/waypoint-vite vite@8 @vitejs/plugin-rsc@0.5
pnpm add -D typescript@7 @types/node@24
pnpm add -D @types/react@19 @types/react-dom@19
```

### Configure Vite

Create `vite.config.ts` in the project root. The Waypoint plugin configures `@vitejs/plugin-rsc` and
builds the server and browser code for your routes.

```ts title="vite.config.ts" group="first-page"
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

export default defineConfig({
  plugins: [waypoint()],
})
```

### Create a home page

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

### Configure TypeScript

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

### Run the development server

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

```sh title="pnpm"
pnpm typecheck
pnpm build
pnpm start
```

```sh title="npm"
npm run typecheck
npm run build
npm start
```

Open `http://127.0.0.1:3000/`. For deployment, keep the entire `dist/` directory together. See
[Production Builds](../guides/deployment.md) for hosting options.
