import type { apiRouteQuery as BrowserQuery } from '../query'

import { fetchBaseQuery } from '@reduxjs/toolkit/query'

import { discardResponse } from '../modules/response'
import { requestContext } from '../request-context'
import { apiRouteRequest } from './api-routes'

function fetchError(error: string) {
  return { error: { status: 'FETCH_ERROR' as const, error } }
}

function localUrl(path: string, parent: URL) {
  const url = URL.parse(path, parent.href)
  if (!url || url.username || url.password || url.origin !== parent.origin) return
  if (url.protocol === 'https:' || url.protocol === 'http:') return url
}

/** Inherit only credentials, after checking RTK Query's final URL. Keep them out of the request in RTK's meta. */
function localRequest(parent: Request, request: Request, signal: AbortSignal) {
  const headers = new Headers(request.headers)
  if (request.credentials !== 'omit') {
    for (const name of ['Cookie', 'Authorization']) {
      const value = parent.headers.get(name)
      if (value !== null && !headers.has(name)) headers.set(name, value)
    }
  }

  return new Request(request, {
    headers,
    redirect: 'manual',
    // FetchArgs.signal can override api.signal. Keep both, including any timeout RTK added.
    signal: AbortSignal.any([parent.signal, signal, request.signal]),
  })
}

/** The server export has no network transport, even outside a request or when the app has no API routes. */
export const apiRouteQuery: typeof BrowserQuery = (options = {}) => {
  return (arg, api, extraOptions) => {
    const context = requestContext(api)
    if (!context) return fetchError('apiRouteQuery requires the Waypoint request context on the server.')

    // RTK constructs a Request before calling fetchFn. Make its base absolute and let it join the endpoint
    // and serialize params. Without a base, resolve the endpoint as the browser would on this page.
    const { request, dispatch } = context.get(apiRouteRequest)
    const parent = new URL(request.url)
    const path = typeof arg === 'string' ? arg : arg.url
    const url = localUrl(path, parent)
    const base = localUrl(options.baseUrl || '.', parent)
    if (!url || !base) return fetchError('apiRouteQuery requires a valid same-origin URL.')

    let queryArg = arg
    if (!options.baseUrl || path.startsWith('//')) {
      queryArg = typeof arg === 'string' ? url.href : { ...arg, url: url.href }
    }

    const query = fetchBaseQuery({
      timeout: 30_000,
      ...options,
      baseUrl: base.href,
      prepareHeaders: (headers, info) => options.prepareHeaders?.(headers, { ...info, arg }),
      async fetchFn(input) {
        if (!(input instanceof Request) || !localUrl(input.url, parent)) {
          throw new TypeError('apiRouteQuery requires a same-origin request.')
        }

        const response = await dispatch(localRequest(request, input, api.signal))

        // fetchBaseQuery consumes the entire body, including a clone for error reporting.
        if (response.headers.get('Content-Type')?.split(';')[0]?.trim().toLowerCase() === 'text/event-stream') {
          discardResponse(response)
          throw new TypeError('apiRouteQuery cannot consume an event stream.')
        }

        return response
      },
    })

    return query(queryArg, api, extraOptions)
  }
}
