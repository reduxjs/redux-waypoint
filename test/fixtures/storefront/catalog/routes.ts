import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

export const routes = defineRoutes([
  layout('./routes/layout.tsx', [index('./routes/welcome.tsx'), route('catalog', './routes/catalog.tsx')]),
])
