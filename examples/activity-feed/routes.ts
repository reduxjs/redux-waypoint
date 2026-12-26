import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

/** The root layout wraps a list of projects at `/` and each project's activity at `/projects/:projectId`. */
export const routes = defineRoutes([
  layout('./routes/root.tsx', [index('./routes/projects.tsx'), route('projects/:projectId', './routes/activity.tsx')]),
  route('api/projects/:projectId/activity', './routes/activity.api.ts'),
  route('api/authors', './routes/authors.api.ts'),
  route('api/*', './routes/not-found.api.ts'),
])
