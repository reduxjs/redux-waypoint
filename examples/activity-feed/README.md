# Project activity feed

The [activity feed](./routes/activity.tsx) uses RTK Query to call two [API routes](../../docs/guides/api-routes.md).
One returns [a page of updates](./routes/activity.api.ts) and the other looks up [their authors](./routes/authors.api.ts)
in a single request. Posting an update calls a route action and refreshes the feed.
