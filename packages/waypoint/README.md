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

A relative destination starts at the route that renders the link or calls the hook. In a persistent `/projects` layout, `./settings` always links to `/projects/settings`, even while the layout displays `/projects/42`. Each leading `..` climbs one path-contributing route. Layouts and indexes that share a URL add no level. Query-only and fragment-only destinations refer to the full current URL.
