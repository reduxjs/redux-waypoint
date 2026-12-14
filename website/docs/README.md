# Redux Waypoint documentation site

This private Astro Starlight workspace builds the [Markdown in `docs/`](../../docs/index.md) into a static site.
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

## Add a page

Follow the [authoring guide](../../docs/README.md). Add a Markdown file with a title in an existing section and link
it from its index. The loader excludes `README.md`, `inventory.md`, and files or directories beginning with `_`.
Starlight also omits pages with `draft: true` from production.

The sidebar in [astro.config.ts](./astro.config.ts) sets the order of sections and guide categories. Each
`section()` uses Starlight's automatic discovery with paths relative to this workspace. Add new categories there.
Use `sidebar.label` for a shorter navigation label and `sidebar.order` for a reading sequence. The introductions to
**Getting Started** and **Tutorial: Storefront App** use order 0. Start chapters at 1 and keep numbers out of filenames.

Link to the actual file, for example `[Routing](../guides/routing/index.md#file-based-routing)`. The
[remark plugin](./src/links.ts) resolves relative links from the source page, checks local targets, and converts
Markdown links to directory URLs under `/docs/`. Links outside `docs/` open the corresponding file or directory
on GitHub's `main` branch. Astro processes relative images. Keep page paths lowercase and let filenames determine
slugs. The plugin supplies the same slugs to Starlight Links Validator because its default assumes
`src/content/docs/`. Validation makes no requests to external sites.

## Static output

Mount the **contents** of `website/docs/dist/` at `/docs/`. For example, `dist/index.html` serves `/docs/` and
`dist/guides/routing/index.html` serves `/docs/guides/routing/`. Include `_astro/`, `pagefind/`, the favicon, and
`404.html`. Astro's `base` sets the public prefix without adding another `docs/` directory. Set Astro's `site`
when the production origin is known. Until then, the sitemap integration warns and skips generation.
