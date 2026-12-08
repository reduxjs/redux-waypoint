import { defineRoutes, layout, route } from '@reduxjs/waypoint'

/**
 * A project workspace. The root layout keeps a browser-only RTK Query hook mounted on every page. A project's forms
 * call its actions, and its child routes read the project service with RTK Query. The notes pages show managed
 * components in a persistent layout and in a Server Component. The report pages choose their response's status and
 * cookies, or answer with a Response of their own.
 */
export const routes = defineRoutes([
  layout('./routes/root.tsx', [
    route('projects/:id', './routes/project.tsx', [
      route('activity', './routes/activity.tsx'),
      route('edit', './routes/edit.tsx'),
      route('summary', './routes/summary.tsx'),
      route('members', './routes/members.tsx'),
    ]),
    route('archived', './routes/archived.tsx'),
    route('notes', './routes/notes-layout.tsx', [route(':id', './routes/notes.tsx')]),
    route('note/:id', './routes/note.server.tsx'),
    route('reports', './routes/reports.tsx', [route(':id', './routes/report.tsx')]),
  ]),
])
