import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  layout('./routes/layout.server.tsx', [
    index('./routes/home.server.tsx'),
    route('blog', './routes/blog.server.tsx'),
    route('blog/:slug', './routes/post.server.tsx'),
  ]),
])
