import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

/**
 * Files ending in `.server.tsx` render as Server Components: only their output reaches the browser. The other routes
 * are client components that hydrate and respond to the reader.
 */
export const routes = defineRoutes([
  layout('./routes/reader.tsx', [
    index('./routes/articles.server.tsx'),
    route('articles/:slug', './routes/article.server.tsx', [index('./routes/read-toggle.tsx')]),
  ]),
])
