# Redux Waypoint 🧭 with React Server Components

Build the application and its workspace dependencies, then start the standalone server.

```sh
pnpm --filter waypoint-example-rsc... build
pnpm --filter waypoint-example-rsc start
```

Open `/projects/42?demo=slow` and choose **Rename locally** while the update is pending. The route displays its new selected title immediately. The example's reducer preserves your edit when the deferred update arrives.

The project route is an ordinary interactive component. Its index route, `detail.server.tsx`, renders on the server and appears inside the project through `children`. The loader and selector share the route module with its component. `routes.ts` describes the tree and `store.ts` configures its Redux reducer.

For development, run `pnpm --filter waypoint-example-rsc dev`. The example uses sample data by default. Set `PROJECT_SERVICE_ORIGIN` to read from a project service that returns plain text at `/projects/:id/detail` and `/projects/:id/update`.

Open `/notes/alpha?demo=slow` for reusable components discovered during SSR. The two alpha notes share their loader, each **Save note** button has local state, and **Toggle project IDs** updates both projections through Redux. The beta note loads independently. Visit `/notes/archived` for a local failure. **Show another note** illustrates an input first mounted in the browser.

**Latest note** visits `/note/beta` through Flight. Its explicit Server Component reaches the same `ProjectNote` module on the server during navigation.
