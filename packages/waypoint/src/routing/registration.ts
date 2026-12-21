import type { RouteManifest } from './route-tree'

/**
 * Augment this interface once per TypeScript program to complete and check route patterns.
 * Use the inferred result of `defineRoutes` so the manifest retains its literal patterns.
 *
 * `Link`, GET forms and `useNavigate` check absolute templates with parameter or splat segments. Concrete URLs
 * and relative destinations remain open. `routeData` and `useRouteData` check the full pattern, including
 * static paths. Pattern lookups need the module type. Named lookups infer it from `NamedRouteModules`.
 * Both check ancestry at runtime.
 *
 * @example
 * const routes = defineRoutes([route('projects/:projectId', './project.tsx')])
 *
 * declare module '@reduxjs/waypoint' {
 *   interface Register {
 *     routes: typeof routes
 *   }
 * }
 */
export interface Register {}

/** Generated application declarations associate each route name with its module, independently of URL patterns. */
export interface NamedRouteModules {}

/** Unregistered applications can name any absolute pattern, including routes discovered at build time. */
export type RegisteredPattern = Register extends { routes: infer Routes extends RouteManifest }
  ? Routes[number]['pattern']
  : `/${string}`
