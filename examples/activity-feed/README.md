# Project activity feed

The [activity feed](./routes/activity.tsx) uses RTK Query to call two [API routes](../../docs/guides/api-routes.md).
One returns [a page of updates](./routes/activity.api.ts) and the other looks up [their authors](./routes/authors.api.ts)
in a single request. Posting an update calls a route action and refreshes the feed.

The [shared endpoints](./feed-api.ts) use `apiRouteQuery` to run both API routes directly on the
server. Open Atlas and watch the Network panel. The first five updates and their authors arrive
with the page. Choose **Load older activity** to fetch the next page in the browser.
