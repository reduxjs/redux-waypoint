# Basic document rendering

From the repository root, build the example and its workspace dependencies, then start it:

```sh
pnpm install
pnpm --filter waypoint-example-basic... build
pnpm --filter waypoint-example-basic start
```

The example bundles `app.ts` as `dist/server.mjs`. Its default export takes a
`Request` and returns a `Promise<Response>`. The `waypoint-server` CLI serves this handler.

Open [the example](http://127.0.0.1:3000) and follow the links to
`/projects/42` or `/projects/caf%C3%A9`. Each request renders a complete HTML
document. The projects layout loads the list of project links. Its child looks
up a project by the decoded ID and renders its name and description. Set `HOST`
or `PORT` to change the listening address.

On `/projects?sort=name`, the layout loader dispatches a sort preference to the
request’s Redux store and starts loading the project list. The layout’s named
`select` calls `read(loaderData.projects)` and uses the sort preference to
produce ordered links. The component renders those links from `data.links`.

Selectors are synchronous and pure. Start asynchronous work in the loader so
each evaluation reads or returns the same Promise for that work. While a
selection is pending, Redux state changes and selected dependencies settling
can both trigger a fresh evaluation. Before a module first renders, the server
checks its selection against the current Redux state, including changes made
while an enclosing layout was pending. If the selected component suspends in
React's `use`, its retry receives the same props. Its `useSelector` hooks
read the Redux snapshot that produced those props. A child route first
reached on that retry sees the current store. Subsequent dispatches cannot
update HTML already sent to the browser.
An unused loader promise stays in `loaderData`, with its rejection observed;
only selected dependencies block this module or reach its error presentation.

Open `/projects/42?demo=slow` to see the project’s `Pending` presentation inside
the projects layout. When the details arrive, an ordinary child reads the
nested update promise with React’s `use` under its own `Suspense` boundary.
Open `/projects/42?demo=error` to see the route’s `Error` presentation.

On the server, a module’s `Error` owns loader, selector, and required-field failures
down to the next module with its own `Error`. Its layout waits for the work it owns
before revealing its normal content. This lets it show the right error view
even when a descendant fails late. While the layout is waiting, its own
fallback may appear before a child's `Pending` can render. An independently
owned child can stream inside an already visible layout. If native Suspense
delays a child's first render until after its error owner has streamed, a newly
failing selection shows the owner's error presentation at the child's position.

A failure with no owning `Error` gets a generic 500 page if the shell has yet
to stream. Once headers and ancestor HTML have been sent, the status is fixed
and the failing module displays a generic error in place. Unexpected component
render exceptions produce a generic 500 before the shell, or stop the response
stream afterward. Client recovery would require a hydrated application.

Modules own promises nested inside loader fields, including handling any
rejection that could happen before a component calls `use`.
