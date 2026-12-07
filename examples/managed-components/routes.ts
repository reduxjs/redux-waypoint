import { defineRoutes, index, layout } from '@reduxjs/waypoint'

/** One page: the comparison at `/`. The product cards are managed components, not routes. */
export const routes = defineRoutes([layout('./routes/root.tsx', [index('./routes/compare.tsx')])])
