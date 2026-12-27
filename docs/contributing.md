---
title: Contributing to Redux Waypoint
---

## Set up the repository

Follow the [repository setup instructions](../CONTRIBUTING.md) to install Node.js, pnpm, and the
workspace dependencies. Run commands from the repository root. Use `pnpm test:watch` while working
on the framework or `pnpm docs:dev` to preview documentation changes. The dev server watches your
local Markdown at <http://localhost:4321/docs/> and works offline after setup.

Write each page once. Your changes appear in **Next** when they land on `main`. **Latest** shows the
docs from the Git tag for the release on npm, so even corrections appear there with the next
release. To compare both versions locally, run `pnpm docs:build` and then `pnpm docs:preview`.

To write a new page, pick a topic from the [documentation inventory](./inventory.md). Keep plans in
the inventory and link from reader-facing pages only when the destination exists.

## Choose the right kind of page

- **Getting started** helps a new reader build their first page. State what they'll build, list
  prerequisites, and show the expected result. Keep the Quick Start to one exercise readers can
  finish in 5 to 10 minutes.
- **Core Concepts** defines terms and summarizes behavior. Link to guides for implementation
  details.
- **Tutorial chapters** teach by building Waypoint Outfitters in sequence. Start from the previous
  chapter's working store, introduce one change, show where the code goes, and end with something
  the reader can try.
- **Guides** solve one task in an existing application. Name the goal, state the starting
  assumptions, show the steps, and explain how to tell it worked. A reader can start here without
  completing the tutorial.
- **API references** answer a specific question about a public contract. Give the import or module
  location, signature, inputs, return value, defaults, and failure behavior as applicable. Include a
  small example and link to a guide for a longer explanation.
- **Examples** point to complete apps in [`examples/`](../examples/README.md). Tell readers what to
  run, what to try, and which source files explain the result. Keep the working code in the app.

## Write for React developers

Write for readers who know the basics of React and TypeScript and have no prior Redux experience.
Start with a route and its data. Introduce Redux when it solves a concrete problem, such as keeping
a preference across pages. Explain each new term when it first matters.

Use config-based routing by default. Export `routes` from `routes.ts` using `defineRoutes` and call
`waypoint()` in `vite.config.ts`. Teach file-based routing separately in an app without a route
configuration file.

## Write a guide for someone arriving from search

Start with what the feature does and when to reach for it. Get to a small working example quickly.
Use questions or tasks as headings. Explain what Waypoint does with the code, including defaults,
what runs on the server or in the browser, and what changes on the next request or render.

Keep the feature at the center of the page. Use short examples readers can adapt independently.
Avoid building one sample app throughout a guide. Use concrete values and name the application
functions a reader supplies. Leave unrelated setup, sample databases, and styling out. A guide
should work without the tutorial or a checkout of an example. Link to runnable apps for further
exploration.

Check behavior against public exports, source, tests, and examples. Keep guide snippets in the type
checker. Use grouped files and hidden declarations for supporting code. Avoid `no-check` in guides.
Read the finished guide on its own and check that someone can use it without following its links.

## Make the Markdown stand on its own

Use standard `.md` files, lowercase kebab-case paths, and `index.md` for section overviews. Give
each reader page minimal YAML frontmatter compatible with Starlight. Use the title as the page
heading and start subsections at `##`.

```md
---
title: Sharing a layout
---

Keep a project header visible as readers switch between the overview and the task list.

## Nest the two pages
```

- Link directly to Markdown files using paths relative to the current file, including the `.md`
  extension. For example, the [guides index](./guides/index.md) is at `./guides/index.md` from this
  file.
- Use relative image paths and descriptive alt text. Check the filename's capitalization on disk.
- Keep explanations, instructions, and expected results readable without a running site. Use MDX or
  site-specific components only when there's a compelling reason. An interactive demo should
  supplement an explanation readers can follow here.

## Write code examples

Use TypeScript (`ts`) and TSX (`tsx`) exclusively for application code. Use standard fenced code
blocks. Use `sh` for terminal commands and `json` for JSON configuration. Add optional
`title="filename.ts"` metadata when it helps readers place a file.

````md
```ts title="routes.ts"
import { defineRoutes, index } from '@reduxjs/waypoint'

export const routes = defineRoutes([index('./routes/home.tsx')])
```
````

Run `pnpm docs:typecheck` from the repository root to check `ts`, `typescript`, and `tsx` blocks.
The checker also runs as part of `pnpm check`. Include imports and enough context for each example
to compile. Reserve `no-check` for intentionally incomplete excerpts and explain what the excerpt
leaves out. See the
[example authoring instructions](../tools/docs-typecheck/README.md#writing-examples) for file names,
groups, hidden setup, and intentional errors.

For Storefront chapters, the type checker matches
[focused excerpts against a checkpoint](../tools/docs-typecheck/README.md#storefront-excerpts). The
example smoke tests also compare complete route listings byte for byte with their checkpoint files.
If the narrower Markdown print width would reflow a listing or excerpt, put `<!-- oxfmt-ignore -->`
immediately before that fence. After formatting, check both kinds of snippets without rebuilding the
app.

```sh
node --test --test-name-pattern="route listings" test/storefront.smoke.ts
```

Prefer inferred types. For instance, let TypeScript infer a loader's return type and use
`Route.Props` to connect it to the view. Mark the fence with `route` or `component` for generated
types. Keep imports together in short examples. You can use inline `type` specifiers to import types
and values from the same package. The formatter preserves import order and spacing in documentation
examples. Otherwise, follow the [repository conventions](../AGENTS.md). Let the Vite integration
determine server and browser boundaries. Leave React directives out of examples.

## Keep pages current

When you change a public API, update its reference, affected guides, tutorial steps, and examples in
the same change. Check the package exports and actual behavior, including errors and defaults. Keep
internal entry points out of application examples.

When a page is ready, link it from the relevant section or the [docs README](./README.md) and remove
its proposed filename from the inventory. Use `sidebar.order` for automatically ordered sections.
Keep guides directly under `guides/`, link them from the [overview](./guides/index.md), and add
their slugs to the appropriate group in [the sidebar](../website/docs/sidebar.ts). This keeps URLs
stable when groups change.

Follow the links in a clone and check the Markdown on GitHub. Run `pnpm docs:build` to check links
and headings. See the [site README](../website/docs/README.md) for navigation and search. Run
`pnpm format` and `pnpm check` before submitting your changes.
