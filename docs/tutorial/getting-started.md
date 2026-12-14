---
title: '1. Getting Started'
sidebar:
  order: 1
---

We're going to build Waypoint Outfitters, a fictional outdoor equipment store. Imagine you're looking
for a tent for a weekend trip. You want to browse the catalog, narrow it down to tents, and open a
product page to see whether a particular tent will fit everyone.

Over the course of the tutorial, we'll build those pages, add search and filters, and let shoppers put
items in a cart. They'll be able to sign in, check out, and see an order confirmation. **Pay with WayPal**
will be a button that completes the order in our app. There's no payment provider to set up.

Today we'll get the storefront running and make our first edit.

## What you'll learn

- How to start a Waypoint app and see your changes in the browser.
- How to find the React component for a URL.
- How to get a fresh copy of the app at the end of a chapter.

## Check your tools

If you've written React components and used basic TypeScript, you're ready. You'll need Node.js 24.20
or newer in the 24.x line, or Node.js 26 or later. We'll use pnpm 12. Check your versions in a terminal.

```sh
node --version
pnpm --version
```

If either command is missing, install [Node.js](https://nodejs.org/en/download) or
[pnpm](https://pnpm.io/installation) before continuing.

## Start the storefront

[Download starter project](../../examples/storefront/README.md#download-starter-project)

Extract the ZIP. Open a terminal in the `waypoint-outfitters` folder that contains `package.json` and
`checkpoints/`. This is the **project root**. Run these commands there.

```sh
pnpm install
node checkpoints/create.ts starter my-shop
cd .work/my-shop
pnpm typecheck
pnpm dev
```

The first command installs the packages once for all 14 chapters. The second creates an editable copy called `my-shop`.
Open `.work/my-shop` in your editor. If your file browser hides folders that start with a dot, you can
enter the path directly in your editor's **Open Folder** dialog.

`pnpm typecheck` checks your TypeScript. `pnpm dev` starts Vite, the development server. Open the
local URL it prints, usually `http://localhost:5173/`. You should see the Waypoint Outfitters name, a
tent by a lake, and the heading **Take the long way.**

## Edit the homepage heading

Leave Vite running and keep the homepage open in your browser. In your editor, open
`routes/home.tsx` and find the `<h1>` that says “Take the long way.”

Change the heading to “Meet me at camp.” and save the file. Vite updates the page in your
browser as soon as you save. If you still see the old heading, check that the file you're
editing and the terminal running Vite are both in `.work/my-shop`.

Undo the edit and save again. You should see “Take the long way.” back on the page.

## How Waypoint finds the homepage

How did Waypoint know to show that component at `/`? Open `routes.ts` in your copy. Here's the
entire route configuration.

```ts title="routes.ts"
import { defineRoutes, index } from '@reduxjs/waypoint'

export const routes = defineRoutes([index('./routes/home.tsx')])
```

The `index` entry points to `routes/home.tsx`. At the top of the route tree, that makes `Home` the
component for `/`. The filename could have been `welcome.tsx`. The entry in `routes.ts` is what
connects it to the URL.

Here are the other files we'll be using. You can leave them as they are for now.

| File                 | What it's for                                                                              |
| -------------------- | ------------------------------------------------------------------------------------------ |
| `vite.config.ts`     | Passes the route list to the Waypoint plugin with `waypoint({ routes })`.                  |
| `catalog.server.ts`  | Provides products and reviews so we can work with real data without setting up a database. |
| `storefront.css`     | Supplies styles for the entire store as we add each feature.                               |
| `public/`            | Contains the mountain logo, campsite scene, and product illustrations.                     |
| `tsconfig.json`      | Checks our React code with browser types.                                                  |
| `tsconfig.node.json` | Checks the Vite configuration, route list, and server files with Node.js types.            |

There's also a small `middleware.server.ts` file that sets the language of each page to English for
screen readers.

## Pick up from a checkpoint

A **checkpoint** is the working app at the end of a chapter. You've already used one. We didn't make
any permanent changes in this chapter, so `starter` is the completed checkpoint for Chapter 1.

Keep working in `my-shop` as you read. If you want to compare your code or start over, open a second
terminal at the project root and make a separate copy.

```sh
node checkpoints/create.ts starter reference
```

Compare `.work/reference` and `.work/my-shop` in your editor. To run the reference copy, stop the
first server with Ctrl+C, then run `cd .work/reference` and `pnpm dev` from the project root.
Both copies share the packages you installed. Each has its own files, and the command refuses to
overwrite an existing folder.

To skip ahead, use the checkpoint from the **previous** chapter. For example, `routes-and-navigation`
is the end of Chapter 2 and the starting point for Chapter 3. Leave the original files at the project
root unchanged so you can always make a fresh copy.

### Follow a change across files

Run every `node checkpoints/create.ts` command in `waypoint-outfitters`. Run `pnpm dev` and
`pnpm typecheck` inside the working copy. Stop Vite with Ctrl+C before switching copies.
A new server starts with fresh sample data.

Later chapters show just the parts of longer files that change. Keep the rest. When we supply
a helper, copy it from the named folder under `waypoint-outfitters/checkpoints/` into the same
relative path in your working copy. Those folders contain only the changes for one chapter.
Use the copy command when you want a whole running app.

## What you learned

You can now find the component for `/`, edit it, and see the result with `pnpm dev`. You also know how
to make a second copy without losing your work.

In [2. Routes and Navigation](./routes-and-navigation.md), we'll give shoppers a way to get from
the homepage to the catalog and back.
