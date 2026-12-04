import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  layout('./routes/root.tsx', [
    route('notes/:id', './routes/notes.tsx'),
    route('note/:id', './routes/note.server.tsx'),
    route('projects/:id', './routes/project.tsx', [index('./routes/detail.server.tsx')]),
  ]),
])
