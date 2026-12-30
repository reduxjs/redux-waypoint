import type { FetchBaseQueryFn } from '@reduxjs/toolkit/query'

import { apiRouteQuery } from '@reduxjs/waypoint/query'
import { expectTypeOf, test } from 'vitest'

test('accepts fetchBaseQuery options and preserves its argument, result and metadata types', () => {
  expectTypeOf(apiRouteQuery()).toEqualTypeOf<FetchBaseQueryFn>()
  expectTypeOf(
    apiRouteQuery({
      baseUrl: '/reports',
      prepareHeaders(headers, { endpoint }) {
        headers.set('X-Endpoint', endpoint)
      },
      responseHandler: 'content-type',
      validateStatus: (response) => response.ok,
    }),
  ).toEqualTypeOf<FetchBaseQueryFn>()

  // @ts-expect-error Waypoint supplies the transport.
  apiRouteQuery({ fetchFn: fetch })
})
