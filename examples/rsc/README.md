# Redux Waypoint 🧭 with React Server Components

Build the application and its workspace dependencies, then start the standalone server.

```sh
pnpm --filter waypoint-example-rsc... build
pnpm --filter waypoint-example-rsc start
```

Open `/projects/42?demo=slow` and choose **Rename locally** while the update is pending. The route displays its new selected title immediately. The example's reducer preserves your edit when the deferred update arrives.

The project route is an ordinary interactive component. Its index route, `detail.server.tsx`, renders on the server and appears inside the project through `children`. The loader and selector share the route module with its component. `routes.ts` describes the tree and `store.ts` configures its Redux reducer.

For development, run `pnpm --filter waypoint-example-rsc dev`. The example uses sample data by default. Set `PROJECT_SERVICE_ORIGIN` to read from a project service that returns plain text at `/projects/:id/detail` and `/projects/:id/update`.

Open `/notes/alpha?demo=slow` or follow **Project notes** from another page. The layout and its child page both show the current project’s note. These two copies share a loader request and each **Save note** button has its own state. The pinned beta note loads independently. Save it, change **Pinned note first**, and follow **Gamma notes**. The layout keeps both choices while the new project's notes load. **Toggle project IDs** updates the headings through Redux.

Use **Refresh page** to fetch the current project notes again. Saved notes and the layout order persist while the new request runs. A failed server lookup offers **Retry note**, which fetches the page again through the project service.

**Latest note** renders the same managed component from an explicit Server Component. Visit `/notes/archived` for a failed lookup. **Show another note** demonstrates the local error for an input first requested by a browser interaction.
