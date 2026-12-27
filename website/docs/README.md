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
| `pnpm docs:build`     | Build both versions, index each with Pagefind, and validate internal links and heading fragments.  |
| `pnpm docs:preview`   | Serve [Latest](http://localhost:4321/docs/) and [Next](http://localhost:4321/docs/next/) together. |

Use `pnpm docs:dev` while writing. It shows only your working tree at `/docs/` and works offline after
installation. Stop the dev server before previewing on the same port.

## Compare releases

Run `pnpm docs:build` followed by `pnpm docs:preview` to try search and switch versions in the header.

- **Latest** at `/docs/` uses the Git tag for the `latest` dist-tag of `@reduxjs/waypoint` on npm.
  For example, version `0.10.0` selects `v0.10.0`. Corrections reach Latest with the next release.
- **Next** at `/docs/next/` uses the working tree. On the public site this is `main`. In a pull request
  preview it includes the proposed changes.

To compare against a specific release, run `WAYPOINT_DOCS_VERSION=0.10.0 pnpm docs:build`.
This skips the npm lookup. If the tag is available locally, the build can run offline. Otherwise
the [build script](./build.ts) fetches just that revision from GitHub into a temporary directory.
An invalid version or missing release fails the build.

The npm [publishing workflow](../../.github/workflows/publish.yml) requests a fresh build of `main`
after verifying publication. That build picks up the new dist-tag even if there are no new commits.
Both versions stay available when their content is identical.

Run `pnpm check` for formatting, lint, types, and tests. Run `pnpm --filter waypoint-docs test:browser`
with Chrome installed to exercise version switching and search using local release fixtures.

## Storefront download

The [download endpoint](./src/pages/downloads/waypoint-outfitters.zip.ts) serves
`/docs/downloads/waypoint-outfitters.zip` during `pnpm docs:dev`. Each build writes its own
`downloads/waypoint-outfitters.zip`. Keep the ZIP out of Git.

Link to [the starter instructions](../../examples/storefront/README.md#download-starter-project) in tutorial
Markdown. The links plugin turns that specific fragment into the download URL on the site. GitHub opens the
README instead. The [archive builder](./src/storefront.ts) uses the starter's source list and registered
checkpoint directories from the same revision as the tutorial. It converts that revision's catalog
entries to compatible ranges. Latest pins Waypoint packages to the release. The development download
uses npm's `latest` for those packages, so unreleased APIs may still be unavailable.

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

[The sidebar](./sidebar.ts) sets the order of sections. Guides are grouped explicitly by
slug, so add each new guide to its group and the [overview](../../docs/guides/index.md). Starlight discovers
the other sections automatically. Keep pages directly in their section directory. Use `sidebar.label` for the navigation
label and `sidebar.order` for automatically ordered pages. Start pages at 1 and reserve 0 for an optional section overview.

Link to the actual file, for example `[Routing](../guides/routing.md#file-based-routing)`. The
[remark plugin](./src/links.ts) resolves relative links from the source page, checks local targets, and converts
Markdown links to directory URLs within the selected version. Links to the README, inventory, authoring guide,
and files outside `docs/` open on GitHub at the release tag for Latest or the checkout commit for Next.
Astro processes relative images. Keep page paths lowercase and let filenames
determine slugs. The plugin supplies the same slugs to Starlight Links Validator because its default assumes
`src/content/docs/`. Validation makes no requests to external sites.

## Static output

Both Astro builds use the current presentation and dependencies. Each reads its own Markdown,
sidebar, assets, and examples. After validation and indexing, the build script places Next under
`next/` in the Latest output. The website Worker mounts the **contents** of `website/docs/dist/` at
`/docs/`. Each version's root and `getting-started/` redirect to its introduction.

The [production URL](../shared/metadata.ts) supplies the origin for canonical links. The sitemap at
`/docs/sitemap-index.xml` lists Latest pages. Next and all preview pages use `noindex`.
