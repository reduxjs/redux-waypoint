import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'

/** The root layout wraps the list of cities at `/` and each city's forecast at `/cities/:cityId`. */
export const routes = defineRoutes([
  layout('./routes/root.tsx', [index('./routes/cities.tsx'), route('cities/:cityId', './routes/forecast.tsx')]),
])
