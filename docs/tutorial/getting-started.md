---
title: '1. Getting Started'
description: >-
  Download the Waypoint Outfitters starter project, run it locally, and make your first change to a
  Redux Waypoint page.
sidebar:
  order: 1
---

Welcome to Waypoint Outfitters! We're going to start with a single page, run it on your machine and
make our first edit. Along the way you'll learn how to find the code for the page you're looking at
and how to get back to a working copy after an experiment.

Imagine we're getting ready for a weekend away. We'll want to search for tents, compare a few
models, read reviews, and put our choice in the cart. Later we'll sign in, enter a shipping address,
and place an order. The checkout button says **Pay with WayPal**, but all it does is complete the
order in our demo. We won't need an account with a payment provider.

## Check your tools

We'll use pnpm 12 and Node.js 24.20 or newer in the 24.x line, or Node.js 26 or later. Here's how to
check what's installed.

```sh
node --version
pnpm --version
```

If you're missing either one, install [Node.js](https://nodejs.org/en/download) or
[pnpm](https://pnpm.io/installation) before continuing.

## Start the storefront

The CLI's `storefront` example gives you the same homepage. For this tutorial, use the ZIP so you
can start from any chapter or compare your code with a working checkpoint.

[Download starter project](../../examples/storefront/README.md#download-starter-project)

Extract the ZIP and open a terminal in `waypoint-outfitters`, the folder that contains
`package.json` and `checkpoints/`. We'll call this the **project root**.

```sh
pnpm install
node checkpoints/create.ts starter my-shop
cd .work/my-shop
pnpm typecheck
pnpm dev
```

There are two directories worth keeping straight here. We installed the packages once at the project
root. The copy command then gave us a separate place to work, `.work/my-shop`. That's where we ran
the TypeScript check and started Vite, our development server.

Open the URL Vite prints, usually `http://localhost:5173/`. You should see a tent by a lake and the
words “Take the long way.”

## Edit the homepage heading

Leave the server running. Open `.work/my-shop` in your editor and find `routes/home.tsx`. If you
can't see `.work`, try typing the path directly into your editor's Open Folder dialog. Some file
browsers hide directories whose names start with a dot.

In `Home`, change the text inside the `<h1>` to “Meet me at camp.” Save the file and look at the
browser. Vite should have updated the heading for you.

> Still seeing the old text? There are two copies of `routes/home.tsx`. Check that you're editing
> the one in `.work/my-shop` and that the terminal running Vite is there too.

Undo the edit and save once more. We'll keep the original heading for the rest of the tutorial.

## How Waypoint finds the homepage

Did you notice that we opened `/` in the browser even though the file is called `home.tsx`? Open
`routes.ts` next to `vite.config.ts` in your working copy. The `waypoint()` plugin automatically
reads the `routes` export from this file.

```ts title="routes.ts"
import { defineRoutes, index } from '@reduxjs/waypoint'

export const routes = defineRoutes([index('./routes/home.tsx')])
```

The `index` entry tells Waypoint which file to use at the root URL. That file is a **route module**,
and its default export is the component Waypoint renders. In our case, that's the `Home` component
you just edited.

### What's already in the starter?

We've provided the parts of an outdoor store that would take time away from learning Waypoint.

- `catalog.server.ts` has 15 products and a handful of reviews. We'll have something to load from
  the server without setting up a database.
- `public/` contains the illustrations and logo. `storefront.css` already has the styles for the
  pages we'll build, so keep the class names you see in the examples.
- The copy command generates `waypoint.d.ts` for each checkpoint, so we could check the types before
  starting Vite. Open it and look for `routes/home.tsx`. In the next chapter we'll add two more
  files to that list.
- `tsconfig.json` checks the React code with browser types. It references `tsconfig.node.json`,
  which checks server code and configuration files with Node.js types. `pnpm typecheck` checks both
  projects.

You'll also see a few helpers for the cart, sessions and orders. We'll open those files as we need
them.

## Pick up from a checkpoint

A **checkpoint** is the working app at the end of a chapter. We've already used the first one. Since
we undid our edit, the `starter` checkpoint is also the completed version of Chapter 1.

Suppose you'd like to compare your code with ours. In a second terminal at the project root, make a
fresh copy.

```sh
node checkpoints/create.ts starter reference
```

Open `.work/reference/routes/home.tsx` alongside your version. Changes to one won't touch the other.
If you want to run the reference app, stop the first server with Ctrl+C, change to
`.work/reference`, and run `pnpm dev`. There's no second install.

To jump into a later chapter, use the **previous** chapter's checkpoint. For example,
`routes-and-navigation` is where Chapter 2 ends and Chapter 3 begins. Pick a new folder name each
time. The command will refuse to overwrite an existing copy.

### Which directory should I use?

Run copy commands from `waypoint-outfitters`. Run `pnpm dev` and `pnpm typecheck` from the copy
you're editing. Leave the dev server running as you work. If you switch to a fresh copy, start
`pnpm dev` there. From here on, a path like `routes.ts` means the file in that copy.

You can keep working in `my-shop` all the way through the tutorial. When we show part of a longer
file, we'll tell you what to change and what to keep. The folders under `checkpoints/` contain just
the files that changed in each chapter, so use the copy command to get a complete app.

We've traced one URL to one React component. Let's see what happens when two pages need to share
part of their UI in [2. Routes and Navigation](./routes-and-navigation.md).
