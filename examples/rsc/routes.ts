import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  layout('./routes/root.tsx', [route('projects/:id', './routes/project.tsx', [index('./routes/detail.server.tsx')])]),
])
