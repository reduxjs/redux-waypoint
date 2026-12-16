# Redux Waypoint documentation site

This private Astro Starlight workspace builds the [Markdown in `docs/`](../../docs/README.md) into a static site.
Astro's `glob()` loader reads and watches the original files. Starlight applies its Markdown features to that
directory via `markdown.processedDirs`. No Waypoint server or Cloudflare account is needed.

## Run locally

After [setting up the repository](../../CONTRIBUTING.md), run these commands from the repository root.

| Command               | Purpose                                                                                            |
| --------------------- | -------------------------------------------------------------------------------------------------- |
| `pnpm docs:dev`       | Watch Markdown and site changes at <http://localhost:4321/docs/>.                                  |
| `pnpm docs:typecheck` | Check fenced TypeScript examples with the [standalone tool](../../tools/docs-typecheck/README.md). |
| `pnpm docs:build`     | Generate the site and Pagefind index, and validate internal links and heading fragments.           |
| `pnpm docs:preview`   | Serve the last build at <http://localhost:4321/docs/>. Use this to try search.                     |

Stop the dev server before previewing on the same port. Run `pnpm check` for formatting, lint, types, and tests.
The site builds separately from `pnpm build` so CI only generates it once.

## Storefront download

The [download endpoint](./src/pages/downloads/waypoint-outfitters.zip.ts) serves
`/docs/downloads/waypoint-outfitters.zip` during `pnpm docs:dev`. Running `pnpm docs:build` writes
`website/docs/dist/downloads/waypoint-outfitters.zip`. Deploy `downloads/` with the rest of the static site.
Keep the ZIP out of Git.

Link to [the starter instructions](../../examples/storefront/README.md#download-starter-project) in tutorial
Markdown. The links plugin turns that specific fragment into the download URL on the site. GitHub opens the
README instead. The [archive builder](./src/storefront.ts) uses the starter's source list and registered
checkpoint directories. It converts package references to public releases and installed catalog versions
to compatible ranges. Run `pnpm install` at the repository root before building.

Run `pnpm exec vitest run website/docs/test` to check the archive and link handling. To try the reader
workflow, run `pnpm docs:preview`, download the ZIP from the tutorial, and extract it outside the repository.
Follow the included README. Check that a second copy can run `pnpm typecheck` and `pnpm build` without
another install. See [maintaining checkpoints](../../examples/storefront/checkpoints/README.md) for the
example smoke tests.

## Add a page

Follow the [authoring guide](../../docs/contributing.md). Add a Markdown file in an existing section
and link it from a related page. Include a `title` and a short, page-specific `description` in the frontmatter.
Starlight uses them for search results and social previews.
The loader excludes `README.md`, `inventory.md`, `docs/contributing.md`,
and files or directories beginning with `_`. Starlight also omits pages with `draft: true` from production.

The sidebar in [astro.config.ts](./astro.config.ts) sets the order of sections. Guides are grouped explicitly by
slug, so add each new guide to its group and the [overview](../../docs/guides/index.md). Starlight discovers
the other sections automatically. Keep pages directly in their section directory. Use `sidebar.label` for the navigation
label and `sidebar.order` for automatically ordered pages. Start pages at 1 and reserve 0 for an optional section overview.

Link to the actual file, for example `[Routing](../guides/routing.md#file-based-routing)`. The
[remark plugin](./src/links.ts) resolves relative links from the source page, checks local targets, and converts
Markdown links to directory URLs under `/docs/`. Links to the README, inventory, authoring guide, and files outside
`docs/` open on GitHub's `main` branch. Astro processes relative images. Keep page paths lowercase and let filenames
determine slugs. The plugin supplies the same slugs to Starlight Links Validator because its default assumes
`src/content/docs/`. Validation makes no requests to external sites.

## Static output

Mount the **contents** of `website/docs/dist/` at `/docs/`. Both `/docs/` and `/docs/getting-started/` redirect
to the [Introduction](../../docs/getting-started/introduction.md). Include `_astro/`, `pagefind/`, the favicon,
and `404.html`. Astro's `base` sets the public prefix without adding another `docs/` directory.
The [production URL](../shared/metadata.ts) supplies the origin for canonical links and the sitemap
at `/docs/sitemap-index.xml`.
