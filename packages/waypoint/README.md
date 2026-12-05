# Redux Waypoint 🧭

Redux Waypoint is a Redux-backed routing framework for React in early
development.

Add `waypoint()` from `@reduxjs/waypoint-vite` to the application's Vite plugins to discover pages and layouts in `routes/`. To declare routes explicitly, pass a `defineRoutes(...)` manifest to `waypoint({ routes })`. Applications with their own Redux reducers or middleware can configure them with `defineStore`. The production build runs with `@reduxjs/waypoint-server`.

Use `Link` for anchors and `useNavigate()` for programmatic navigation. Both accept concrete URLs or absolute path templates with inferred parameters.

```tsx
<Link to="/projects/:projectId" params={{ projectId: '42' }}>
  View project
</Link>
```

Call `navigate('/projects/:projectId', { params: { projectId: '42' }, search: { tab: 'activity' }, replace: true })` to replace the current history entry. Push is the default. While a destination is loading, `useNavigation()` exposes its `destination` and `action` (`push`, `replace`, or `traverse`). Once the destination commits, its state returns to `idle`.

Call the function returned by `useRevalidate()` to refresh the current page. It requests the matched routes and their server-reached components again while keeping the current history entry and scroll position. During the request, `useNavigation().action` is `'revalidate'`. The server can refresh slices it previously delivered for this page, including resetting a slice to its reducer default. Slices edited locally since the page arrived keep those edits. Other browser slices keep their values until the server delivers a change for them.

A managed `Error` view can render a retry button when its optional `retry` prop is present. Calling it requests the page again, including the loader that produced the failure. If a browser selection is still waiting on a refreshed loader field, its previous content stays visible until that field settles. A rejection reaches the managed Error view, which can belong to an enclosing layout. A server-only Error view renders on the server, so only client-capable Error views receive the browser callback.

A relative destination starts at the route that renders the link or calls the hook. In a persistent `/projects` layout, `./settings` always links to `/projects/settings`, even while the layout displays `/projects/42`. Each leading `..` climbs one path-contributing route. Layouts and indexes that share a URL add no level. Query-only and fragment-only destinations refer to the full current URL.

## Route inputs

A route, layout, or index can export `params` and `search` schemas implementing Standard Schema V1. Use `LoaderArgs<Module>`, `SelectArgs<Module>`, `RouteProps<Module>`, `PendingProps<Module>`, or `ErrorProps<Module>` with `type Module = typeof import('./index')` to infer their outputs.

Each matched file validates the full decoded path captures and query independently, once per request. A parent's defaults and transforms apply to its own module. An inherited Error receives the inputs of the module that exports it. Schema-free inputs are dictionaries with no prototype. A missing query key is absent, a bare key or empty value is `''`, and a repeated key becomes an array in URL order. Form decoding treats `+` as a space and decodes percent escapes once.

The server waits for all matched input schemas before starting loaders, including asynchronous validators. Schema issues or malformed query encoding produce a generic **400 Bad Request** before any loader runs. A validator that throws is an internal error. HEAD returns the corresponding status without a body. An invalid Flight navigation falls back to the destination's error document.

Selectors and components receive the server's parsed values during rendering, hydration, and navigation. Return Flight-supported values from transforms used by client-capable modules. Route identity and relative links still use the original pathname.
