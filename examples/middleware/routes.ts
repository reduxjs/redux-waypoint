import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

/**
 * Anyone can see the home page and the sign-in page. Everything under `/notes` belongs to the signed-in user, and the
 * notebook layout's middleware guards all of it.
 */
export const routes = defineRoutes([
  layout('./routes/root.tsx', [
    index('./routes/home.tsx'),
    route('sign-in', './routes/sign-in.tsx'),
    route('notes', './routes/notebook.tsx', [index('./routes/notes.tsx'), route(':noteId', './routes/note.tsx')]),
  ]),
])
