import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  layout('./routes/root.tsx', [
    route('notes', './routes/notes-layout.tsx', [route(':id', './routes/notes.tsx')]),
    route('note/:id', './routes/note.server.tsx'),
    route('projects/:id', './routes/project.tsx', [
      index('./routes/detail.server.tsx'),
      route('summary', './routes/summary.tsx'),
      route('members', './routes/members.tsx'),
      route('edit', './routes/edit.tsx'),
      route('activity', './routes/activity.tsx'),
    ]),
    route('sign-in', './routes/sign-in.tsx'),
  ]),
])
