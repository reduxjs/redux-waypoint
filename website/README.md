# Redux Waypoint website

The [homepage](app/) is a Waypoint app at `/`. [Starlight](docs/README.md) builds the
[documentation Markdown](../docs/) separately under `/docs/`.

## Run both sites

After [setting up the workspace](../CONTRIBUTING.md), run these commands from the repository
root in separate terminals.

| Command            | Local address                 |
| ------------------ | ----------------------------- |
| `pnpm website:dev` | <http://localhost:5173/>      |
| `pnpm docs:dev`    | <http://localhost:4321/docs/> |

Open the homepage and follow Get Started or Take the Tutorial. In development,
[`links.ts`](app/links.ts) sends docs links to Starlight on port 4321. Production links
use the same origin and begin with `/docs/`. Use ordinary anchors between the two apps
so the browser loads a new document.

The website commands build the local framework packages before starting Vite, building the
site or checking types. Restart the dev server after changing a framework package.

## Production build

| Command                  | Purpose                                                                                     |
| ------------------------ | ------------------------------------------------------------------------------------------- |
| `pnpm website:typecheck` | Check the browser and Node projects, including the three homepage excerpts.                 |
| `pnpm website:build`     | Build the Waypoint server and client in `website/app/dist/`.                                |
| `pnpm website:start`     | Serve the built homepage at <http://127.0.0.1:3000/> with `waypoint-server`.                |
| `pnpm docs:build`        | Build the docs in `website/docs/dist/`.                                                     |
| `pnpm website:test`      | After both builds, check the served HTML, theme, logo and links against the generated docs. |

The standalone server serves only the Waypoint build. Use the two development servers
to browse between sites locally.

## Search and social previews

Both sites use the [production URL and social metadata](shared/metadata.ts). The
[1200 × 630 preview](shared/public/redux-waypoint.png) uses the homepage illustration and tagline.
Each docs page supplies its own title and description in the Markdown frontmatter.
The [robots.txt file](shared/public/robots.txt) points to Starlight's sitemap. Pull request builds
keep the production canonical URLs and set `noindex` on the homepage and docs.

## Editing the homepage

[`routes.ts`](app/routes.ts) registers the [home route](app/routes/home.server.tsx).
It renders on the server. [Request middleware](app/middleware.server.ts) reads the theme
cookie and sets the document's language and color preference before first paint.
The [theme switcher](app/components/ThemeSwitcher.tsx) is the only interactive component.
Choosing Auto clears the override and lets CSS follow the device.

The [TSX excerpts](app/snippets/) are typechecked as complete modules. Place any supporting
declarations before `// Excerpt` or after `// End`. [Code](app/components/Code.server.tsx)
imports the files as text and highlights the visible portions once when the server module
loads. The narrower formatter setting keeps the examples readable beside the text.

## Comparing typography

In [`app/site.css`](app/site.css), keep one font import alongside the [shared colors](shared/tokens.css).

- Option B uses `@import '../shared/plex.css';` for IBM Plex Sans and IBM Plex Mono. This is the default.
- Option D uses `@import '../shared/source.css';` for Source Serif 4, Source Sans 3 and Source Code Pro.

Vite includes only the selected family set. The [local fonts](shared/fonts/) are Latin WOFF2
files from Fontsource under the SIL Open Font License. The sans and serif families use the
variable weight files and code uses regular weight. Keep the accompanying licenses when
updating the fonts. The [compass SVG](shared/public/redux-waypoint-compass.svg) is served
unchanged from Vite’s public directory.

## Deploy waypoint.reduxjs.org

In Cloudflare Workers Builds, set the production branch to `main` and run both commands from the
repository root (`/`).

| Setting        | Command              |
| -------------- | -------------------- |
| Build command  | `pnpm worker:build`  |
| Deploy command | `pnpm worker:deploy` |

The build compiles the framework packages and Starlight, then runs Vite in Cloudflare mode.
The [Cloudflare adapter](../packages/waypoint-cloudflare/README.md) packages the homepage and docs
together in `website/app/dist/.cloudflare/output/v1/` according to [vite.config.ts](app/vite.config.ts).
[CI](../.github/workflows/ci.yml) runs `pnpm website:test` separately.

To check the build locally, run `pnpm worker:build` followed by `pnpm worker:deploy --dry-run`.
To publish that build, authenticate with the Cloudflare account that owns `reduxjs.org` and run
`pnpm worker:deploy`. It uploads the existing output without rebuilding.

If Cloudflare blocks a deploy because the last update came through the script API, review the live
Worker first. To replace it with the repository build, use `pnpm worker:deploy --force` for that
deploy only. This also replaces any active traffic split.

Check [the homepage](https://waypoint.reduxjs.org/), [Getting Started](https://waypoint.reduxjs.org/docs/getting-started/introduction/)
and [the tutorial](https://waypoint.reduxjs.org/docs/tutorial/). Confirm the theme survives a reload
and the tutorial starter ZIP downloads. To roll back, select the previous version in the Worker's
Deployments tab.

## Pull request previews

The [preview workflow](../.github/workflows/website-preview.yml) builds the homepage and Starlight together
when you open, update or reopen a pull request from this repository. Follow the links in the bot's comment.
Each push updates the same public Preview, named `pr-<number>`. Closing or merging the PR deletes it.
Forks and Dependabot PRs skip the workflow because they cannot use the deployment token.

To reproduce the build, run `WAYPOINT_PREVIEW=true pnpm worker:build`. The workflow transfers only the
Cloudflare build output to a fresh GitHub-hosted runner, which runs `cf previews deploy --prebuilt` with
the PR's Preview name. The build on the self-hosted runner receives no Cloudflare credentials.
