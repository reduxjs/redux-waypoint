import type { FetchArgs } from '@reduxjs/toolkit/query'

import { createApi } from '@reduxjs/toolkit/query'
import { expect, test, vi } from 'vitest'

import { apiRouteQuery } from '../src/query'
import { defineStore } from '../src/store'

test('endpoints cannot loosen the same-origin and redirect restrictions on browser fetches', async () => {
  const endpoint: FetchArgs = {
    url: '/ada',
    params: { page: 2 },
    mode: 'cors',
    redirect: 'follow',
    cache: 'no-store',
    headers: { 'X-Report': 'ada' },
  }
  let preparedArg: string | FetchArgs | undefined
  const reports = createApi({
    baseQuery: apiRouteQuery({
      baseUrl: 'https://example.org/reports',
      mode: 'no-cors',
      redirect: 'manual',
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
      prepareHeaders(_headers, { arg }) {
        preparedArg = arg
      },
    }),
    endpoints: (build) => ({ read: build.query<string, void>({ query: () => endpoint }) }),
  })
  const store = defineStore({ apis: [reports] })({ pathname: '/', pattern: '/' })
  const network = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json('ready'))

  try {
    expect(await store.dispatch(reports.endpoints.read.initiate()).unwrap()).toBe('ready')
    expect(preparedArg).toBe(endpoint)
    expect(network).toHaveBeenCalledOnce()

    const [input, init] = network.mock.calls[0]!
    const outgoing = input instanceof Request && !init ? input : new Request(input, init)
    expect(outgoing.url).toBe('https://example.org/reports/ada?page=2')
    expect(outgoing.mode).toBe('same-origin')
    expect(outgoing.redirect).toBe('error')
    expect(outgoing.credentials).toBe('omit')
    expect(outgoing.referrerPolicy).toBe('no-referrer')
    expect(outgoing.cache).toBe('no-store')
    expect(outgoing.headers.get('X-Report')).toBe('ada')
  } finally {
    network.mockRestore()
    store.dispatch(reports.util.resetApiState())
  }
})
