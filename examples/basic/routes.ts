import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  layout('./routes/root.tsx', [
    index('./routes/home.tsx'),
    route('projects', './routes/projects.tsx', [route(':projectId', './routes/project.tsx')]),
  ]),
])
