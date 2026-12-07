import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

/**
 * The project layout owns `/projects/:projectId` and stays mounted while its two pages, the overview and the tasks,
 * render inside it. Both pages read the project's data from the layout instead of loading it again.
 */
export const routes = defineRoutes([
  layout('./routes/root.tsx', [
    index('./routes/home.tsx'),
    route('projects/:projectId', './routes/project.tsx', [
      index('./routes/overview.tsx'),
      route('tasks', './routes/tasks.tsx'),
    ]),
  ]),
])
