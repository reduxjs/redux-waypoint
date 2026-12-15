import type { RequestMiddleware } from '@reduxjs/waypoint'

import { createCookie, documentAttributes } from '@reduxjs/waypoint'

const preference = createCookie('waypoint-theme')

/** Apply the preference before first paint. With no override, CSS follows the device. */
export const middleware: RequestMiddleware[] = [
  async ({ request, context }, next) => {
    const value = preference.get(request)
    const theme = value === 'light' || value === 'dark' ? value : 'system'
    context.set(documentAttributes, { html: { lang: 'en', 'data-theme': theme } })

    const response = await next()
    response.headers.append('Vary', 'Cookie')
    return response
  },
]
