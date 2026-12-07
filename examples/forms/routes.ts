import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

/** The root layout wraps every page. The contact list is the home page, and each contact has an edit page. */
export const routes = defineRoutes([
  layout('./routes/root.tsx', [index('./routes/contacts.tsx'), route('contacts/:contactId', './routes/contact.tsx')]),
])
