# Weather dashboard

A three-day forecast for a few cities, loaded with an ordinary RTK Query API. It shows how Waypoint works with RTK
Query:

- **Server-loaded queries**: route loaders dispatch the API's queries on the server.
- **Cache hydration**: Waypoint sends the settled results to the browser's RTK Query cache, so the page's hooks find
  them there and don't fetch them again.
- **Selectors**: each route's `select` reads its query with the endpoint's selector and combines it with a Redux
  slice that holds the temperature unit.
- **Ordinary RTK Query hooks**: the forecast page uses `useGetForecastQuery` to refresh the forecast and show when it's
  refreshing.

The weather comes from local sample data in `weather-data.ts`, so the example needs no weather service or API key. A
real application would call a weather API from the endpoints instead.

## Run it

From the repository root:

```sh
pnpm install
pnpm --filter waypoint-example-rtk-query... build
pnpm --filter waypoint-example-rtk-query start
```

Then open http://127.0.0.1:3000. For development with hot reloading, run `pnpm --filter waypoint-example-rtk-query dev`.

## Read these first

1. `weather-api.ts` defines the RTK Query API, exactly as an application without Waypoint would.
2. `store.ts` adds the API to the store with `defineStore` and lists it in `apis`, so Waypoint can deliver its results.
3. `routes/forecast.tsx` runs the query in its `loader`, reads it in `select`, and refreshes it with the hook. The hook
   receives the same argument as the loader, so both use one cache entry.
4. `routes/root.tsx` toggles the unit with React-Redux, and every page that reads it updates.
