import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

// The registered project consumes this module's emitted declaration.
export const routes = defineRoutes([
  layout('./shell.tsx', [
    index('./home.tsx'),
    route('projects/', './projects.tsx', [
      layout('./section.tsx', [
        route(':projectId', './project.tsx', [index('./overview.tsx'), route('files/*', './files.tsx')]),
      ]),
    ]),
    route('about', './about.tsx', [index('./overview.tsx')]),
    route('plugins', './plugins.tsx', [route(process.env.PLUGIN_PATH ?? 'notes', './plugin.tsx')]),
  ]),
])
