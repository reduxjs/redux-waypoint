import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

/** The root layout wraps every page. The todo list is the home page, and each todo has a page of its own. */
export const routes = defineRoutes([
  layout('./routes/root.tsx', [index('./routes/todos.tsx'), route('todos/:id', './routes/todo.tsx')]),
])
