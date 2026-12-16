import { defineRouteMiddleware } from '@astrojs/starlight/route-data'

import { socialMeta } from '../../shared/metadata'

export const onRequest = defineRouteMiddleware(({ locals }) => {
  const route = locals.starlightRoute

  // The homepage and docs share an origin except when running their separate development servers.
  route.siteTitleHref = import.meta.env.DEV ? 'http://localhost:5173/' : '/'

  const noIndex = process.env.WAYPOINT_PREVIEW === 'true' || route.id === '404'
  route.head.push({ tag: 'meta', attrs: { name: 'robots', content: noIndex ? 'noindex' : 'max-image-preview:large' } })

  const { title, description } = route.entry.data
  if (description) {
    for (const attrs of socialMeta(title, description)) route.head.push({ tag: 'meta', attrs })
  }
})
