import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

/** The dashboard layout wraps the project list at `/` and a page for each project at `/projects/:id`. */
export const routes = defineRoutes([
  layout('./routes/dashboard.tsx', [index('./routes/projects.tsx'), route('projects/:id', './routes/project.tsx')]),
])
