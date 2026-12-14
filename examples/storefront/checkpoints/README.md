# Maintaining storefront checkpoints

The [storefront app](../README.md) is the source for `starter`. A chapter checkpoint represents the
completed chapter. To recreate it, [the copy command](./create.ts) starts from the app and applies
each chapter's changed files in reading order through the requested one.

This keeps unchanged assets and configuration in one place. A reviewer can open a changed file on
GitHub and read it in full. A complete snapshot per chapter would repeat most of the app. Sequential
patches would depend on surrounding lines staying the same. With whole files, a later replacement
can hide an earlier fix, so check later copies of a file when changing it.

## Add a chapter

1. Create a working copy of the preceding checkpoint and make the chapter's changes there.
2. Under `checkpoints/`, create a directory named for the chapter's stable slug. Include only added or
   replaced files at their application paths, such as `routes.ts` and `routes/catalog.tsx`.
3. Append an entry to `checkpoints` in [`create.ts`](./create.ts). Set `name` to the directory name,
   `path` to a page that demonstrates the change, and `content` to text rendered on that page. For
   deletions, list relative filenames in `remove`. The command removes them from the new copy before
   applying the chapter's files. A rename is a deletion and an addition.
4. Link the chapter to its starting and completed checkpoints. Update the [reader instructions](../README.md)
   when adding an install requirement. Keep dependencies shared and leave generated copies out of Git.

Chapter 1 ends at `starter`. Compare [Chapter 2](./routes-and-navigation/) with
[Chapter 3](./loading-data/) to see how the second overlay replaces just the products page. For a complete listing, keep the last named fence identical to the file.
For changes to a longer route, mark each excerpt with `checkpoint="dynamic-routes"` (using the actual
chapter name) and the file path in `title`. Include enough surrounding code to place it unambiguously.
The [checker](../../../tools/docs-typecheck/README.md#storefront-excerpts) matches consecutive source
lines and compiles the whole checkpoint. The smoke suite requires coverage of every changed route.
Chapter 14 removes the delay in `reviews.server.ts` and leaves the streaming behavior intact.

The [test fixtures](../../../test/fixtures/storefront) exercise file removal without adding tutorial
steps. If the starter gains a new top-level source file or directory, add it to `starterFiles` in
`create.ts`. Both the copy command and the [download builder](../../../website/docs/README.md#storefront-download)
use that list. The ZIP also includes the registered overlays, so rebuild it whenever a chapter changes.

## Verify the app

After [repository setup](../../../CONTRIBUTING.md), run these commands from the repository root.

```sh
pnpm build:packages
node --test test/storefront.smoke.ts
```

To check just one checkpoint, select its test by name.

```sh
node --test --test-name-pattern="fresh checkpoint loading-data builds" test/storefront.smoke.ts
```

The [suite](../../../test/storefront.smoke.ts) creates a new directory under `examples/storefront/.artifacts/`
for each build. It runs the copy's type check and production build with `node --run`, serves the result with
`waypoint-server`, and checks the rendered HTML. It cleans up its temporary directories and leaves reader
copies alone. Run `pnpm test:examples` after `pnpm build` for all 14 checkpoints.
The [browser journey](../../../packages/waypoint-vite/test/browser/storefront.test.ts) runs once on
the finished shop with `pnpm test:browser`. Use the application directory for each checkpoint when
following the tutorial. The numbered chapter titles and sidebar order are independent of the filenames.

To preview the unmodified starter, run `pnpm --dir examples/storefront dev`. To work on a checkpoint,
run `node checkpoints/create.ts starter my-shop` from `examples/storefront/`, then run `node --run dev`
inside `.work/my-shop/`. Node finds the tools installed in the enclosing example.
