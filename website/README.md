# Redux Waypoint website

The [Waypoint app](app/) serves the homepage at `/` and the [blog](../blog/README.md) at `/blog`.
[Starlight](docs/README.md) builds the published documentation at `/docs/` and the working tree at `/docs/next/`.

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

### Try live cursors

`pnpm website:dev` runs Vite with the [Cloudflare adapter](../packages/waypoint-cloudflare/README.md).
The [server entry](app/server.ts), Waypoint rendering and the [cursor room](app/cursors/room.server.ts)
run together in local workerd. Use the URL Vite prints. No Cloudflare login is needed.
Ctrl+C stops Vite and the Worker.

Open <http://localhost:5173/> in two visible windows. Sharing starts automatically.
Move the pointer, scroll and change your emoji. Under **Powered by Redux**, compare your row
with `state.cursors.byId` in Redux DevTools. Other visitors see your pointer, emoji and country
code when available. Country codes are blank locally.

Choose **Stop sharing** to disconnect across windows or **Share my cursor** to rejoin.
Only the sharing preference and emoji go in `localStorage`. Each connection gets a new ID.

Run these checks from the repository root. The browser suite uses Chrome and starts its own servers.

| Command                                       | Purpose                                                                           |
| --------------------------------------------- | --------------------------------------------------------------------------------- |
| `pnpm test website`                           | Check coordinates, Redux state, reconnects, protocol validation and batching.     |
| `pnpm build:packages`                         | Prepare Waypoint for the browser tests.                                           |
| `pnpm --filter waypoint-website test:browser` | Exercise two pages against the local Worker and check the built blog and preview. |

## Production build

| Command                  | Purpose                                                                       |
| ------------------------ | ----------------------------------------------------------------------------- |
| `pnpm website:typecheck` | Generate Worker types and check the Worker, browser and Node projects.        |
| `pnpm website:build`     | Build the Waypoint server and client in `website/app/dist/`.                  |
| `pnpm website:start`     | Serve the Waypoint site at <http://127.0.0.1:3000/> with `waypoint-server`.   |
| `pnpm docs:build`        | Build Latest and Next in `website/docs/dist/`.                                |
| `pnpm website:test`      | After both builds, check the homepage, blog, and links to the generated docs. |

The standalone Node build uses `waypoint({ server: false })` to skip the Worker entry.
It serves the homepage and blog without live cursors or static docs.

## Search and social previews

Both sites use the [production URL and social metadata](shared/metadata.ts). The
[1200 × 630 preview](shared/public/redux-waypoint.png) uses the homepage illustration and tagline.
Each docs page supplies its own title and description in the Markdown frontmatter.
The [robots.txt file](shared/public/robots.txt) points to Starlight's sitemap. Preview builds
keep the production canonical URLs and set `noindex` on the homepage, blog, and docs.

## Editing the Waypoint app

[`routes.ts`](app/routes.ts) registers the [homepage](app/routes/home.server.tsx), [blog index](app/routes/blog.server.tsx),
and [article route](app/routes/post.server.tsx) under a [shared layout](app/routes/layout.server.tsx).
All four render on the server. [Request middleware](app/middleware.server.ts) reads the theme
cookie and sets the document's language and color preference before first paint.
Choosing Auto in the [theme switcher](app/components/ThemeSwitcher.tsx) clears the override
and lets CSS follow the device.

### Blog

See the [authoring guide](../blog/README.md) to write, preview, and schedule a post.
The [Vite plugin](app/vite.config.ts) uses the [Markdown compiler](app/blog/compile.ts) to build each post into the server bundle.
The site scripts use Vite’s module runner so the config can resolve extensionless TypeScript imports.
Both route loaders [check the publication time](app/blog/posts.server.ts) on each request.

### Homepage

The homepage loader supplies the books for the first three examples. The [loader animation](app/components/loader/animation.ts)
traces each book into the reading list. The [action animation](app/components/actions/animation.ts) shows
a form submission followed by automatic revalidation. Both reuse the server-rendered data and
[playback controls](app/components/walkthrough/Walkthrough.tsx). Choosing a book or replaying a
walkthrough in either example makes no requests.

The [live experiment](app/components/rendering/ReviewExperiment.tsx) mounts
[Reviews](app/components/rendering/Reviews.tsx) when it first enters the viewport. The
[server](app/components/rendering/reviews.server.ts) accepts delays of 0, 1, 3 or 5 seconds.
Changing the selection configures the next request. **Reload reviews** increments the `run`
input because Waypoint reuses results for equivalent inputs. Each explicit reload adds a cache
entry for this page. Retry uses the failed request’s inputs. The timer measures from mounting
the component to receiving its resolved view, including the selected delay.

The last example shows the actual [store registration](app/store.ts). The [cursor slice](app/components/cursors/slice.ts)
receives one action per batch of positions. The table shows your row and up to four others.
The overlay interpolates up to 12 other pointers outside Redux. The [shared protocol](app/cursors/protocol.ts)
uses coordinates between 0 and 1 relative to the entire document.

The [TSX excerpts](app/snippets/) are typechecked as complete modules. Place any supporting
declarations before `// Excerpt` or after `// End`. [Code](app/components/Code.server.tsx)
imports the files as text and highlights the visible portions once when the server module
loads. Managed modules cannot be imported as raw assets, so [Vite](app/vite.config.ts) provides
the marked `Reviews` excerpt only to the RSC build. The narrower formatter setting keeps the examples readable beside the text.

## Comparing typography

In [`app/site.css`](app/site.css), keep one font import alongside the [shared colors](shared/tokens.css).

- Option B uses `@import '../shared/plex.css';` for IBM Plex Sans and IBM Plex Mono. This is the default.
- Option D uses `@import '../shared/source.css';` for Source Serif 4, Source Sans 3 and Source Code Pro.

The selected [text fonts](shared/fonts/) are Latin WOFF2
files from Fontsource under the SIL Open Font License. The sans and serif families use the
variable weight files and code uses regular weight. Keep the accompanying licenses when
updating the fonts. The cursor picker also includes an eight-character [Noto Color Emoji](https://fonts.google.com/noto/specimen/Noto+Color+Emoji)
subset from Google Fonts for systems without emoji support. The [compass SVG](shared/public/redux-waypoint-compass.svg) is served
unchanged from Vite’s public directory.

## Deploy waypoint.reduxjs.org

In Cloudflare Workers Builds, set the production branch to `main` and run both commands from the
repository root (`/`).

| Setting        | Command              |
| -------------- | -------------------- |
| Build command  | `pnpm worker:build`  |
| Deploy command | `pnpm worker:deploy` |

The build compiles the framework packages and Starlight, then runs Vite in Cloudflare mode.
The [Cloudflare adapter](../packages/waypoint-cloudflare/README.md) packages the Waypoint app and docs
with the [Waypoint server entry](app/server.ts) in `website/app/dist/.cloudflare/output/v1/`.
[The configuration](app/worker.config.ts) declares `CursorRoom` as a SQLite-backed Durable Object
export of `redux-waypoint`. The Worker sends WebSocket upgrades at `/cursors/home` to
`ctx.CursorRoom.getByName('home')` and delegates other requests to Waypoint. The room
accepts up to 64 connections. WebSocket attachments keep cursor metadata across hibernation
without writing cursor data to storage.

Run `pnpm worker:test` after either Worker build to serve the packaged site in local workerd.
It checks the homepage, static docs, WebSocket upgrades and recovery after hibernation.
The [Cloudflare configuration](app/cloudflare.config.ts) infers types from the same server entry
and export settings. Vite generates them on startup. `pnpm website:typecheck` also generates
them before checking the [Worker project](app/tsconfig.worker.json).

[CI](../.github/workflows/ci.yml) runs `pnpm website:test` separately.

Include `blog/*` and `website/shared/*` alongside `website/app/*` in the build
watch paths for both production and previews.
The production build enables Workers Logs with query string values redacted and groups failures in Cloudflare
Issues. It includes source maps for the RSC and SSR bundles so stack traces point to the original TypeScript.
Preview builds omit these settings. The site keeps server maps out of the public assets.

To check the build locally, run `pnpm worker:build` followed by `pnpm worker:deploy --dry-run`.
To publish that build, authenticate with the Cloudflare account that owns `reduxjs.org` and run
`pnpm worker:deploy`. It uploads the existing output without rebuilding.

If Cloudflare blocks a deploy because the last update came through the script API, review the live
Worker first. To replace it with the repository build, use `pnpm worker:deploy --force` for that
deploy only. This also replaces any active traffic split.

Check [the homepage](https://waypoint.reduxjs.org/), [Getting Started](https://waypoint.reduxjs.org/docs/getting-started/introduction/)
and [the tutorial](https://waypoint.reduxjs.org/docs/tutorial/). Confirm the theme survives a reload
and the tutorial starter ZIP downloads.

For ordinary rollbacks, select the previous version in the Worker's **Deployments** tab.
Cloudflare [blocks rollbacks across Durable Object class lifecycle changes](https://developers.cloudflare.com/workers/versions-and-deployments/rollbacks/#bindings),
including the first deployment that creates `CursorRoom`. To recover from that deployment,
deploy a corrective version that disables or reverts cursor sharing while retaining the
`CursorRoom` class, its named export and its declaration in [worker.config.ts](app/worker.config.ts).

## Branch previews

Enable [preview builds](https://developers.cloudflare.com/workers/ci-cd/builds/build-branches/)
under **Settings > Build > Branch control**. Use the repository root (`/`) for previews and set
these commands separately from production.

| Setting         | Command                                   |
| --------------- | ----------------------------------------- |
| Build command   | `WAYPOINT_PREVIEW=true pnpm worker:build` |
| Preview command | `pnpm worker:preview`                     |

Set `WAYPOINT_PREVIEW` during the build so the adapter marks the output as a preview and omits the
production domain. The preview command runs `cf previews deploy --prebuilt` in `website/app/dist`.
The CLI gets the branch name from Workers Builds. Each push to a branch other than `main` updates
that branch's preview. For an open pull request, Cloudflare posts the URL in a comment on GitHub.

The branch URL and individual deployment URLs connect to `/cursors/home` on their own origin.
Cloudflare [isolates Durable Objects by Preview](https://developers.cloudflare.com/workers/previews/resources/).
Visitors to the same Preview share its room. Production and other Previews have separate namespaces.
Keep the class on this Worker and import `exports as ctx` from `cloudflare:workers`.
A binding that names the production Worker would send preview traffic to production.
