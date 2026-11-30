import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

// Until build integration binds route modules, the example imports the internal handler here.
import { createDocumentHandler } from '../../packages/waypoint/src/server/document'
import * as home from './routes/home'
import * as project from './routes/project'
import * as projects from './routes/projects'
import * as root from './routes/root'
import { createStore } from './store'

const routes = defineRoutes([
  layout('./routes/root.tsx', [
    index('./routes/home.tsx'),
    route('projects', './routes/projects.tsx', [route(':projectId', './routes/project.tsx')]),
  ]),
])

export default createDocumentHandler(
  routes,
  {
    './routes/root.tsx': root,
    './routes/home.tsx': home,
    './routes/projects.tsx': projects,
    './routes/project.tsx': project,
  },
  createStore,
)
