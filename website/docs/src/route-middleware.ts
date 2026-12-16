import { defineRouteMiddleware } from '@astrojs/starlight/route-data'

export const onRequest = defineRouteMiddleware(({ locals }) => {
  // The homepage and docs share an origin except when running their separate development servers.
  locals.starlightRoute.siteTitleHref = import.meta.env.DEV ? 'http://localhost:5173/' : '/'
})
