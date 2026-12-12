import type { BaseQueryApi } from '@reduxjs/toolkit/query'

import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query'
import { createContextKey, requestContext } from '@reduxjs/waypoint'

export type Product = { id: string; name: string; price: number; watts: number; capacity: string }

export type ProductName = Pick<Product, 'id' | 'name'>

/**
 * The product catalog, which only the server can read. `catalog.server.ts` implements this interface, so the browser
 * never loads the catalog or its code.
 */
export interface Catalog {
  list(): Promise<ProductName[]>
  find(id: string): Promise<Product | undefined>
}

/** Application middleware sets each request's catalog. */
export const catalog = createContextKey<Catalog>('catalog')

/** `SERVER_ONLY` answers a query that runs in the browser, which reads the entries that loaders delivered instead. */
export type ProductsError = { status: 404 } | { status: 'SERVER_ONLY'; error: string }

const serverOnly = (api: BaseQueryApi) => ({
  error: { status: 'SERVER_ONLY' as const, error: `"${api.endpoint}" runs only on the server.` },
})

export const productsApi = createApi({
  reducerPath: 'productsApi',
  baseQuery: fakeBaseQuery<ProductsError>(),
  endpoints: (build) => ({
    listProducts: build.query<ProductName[], void>({
      async queryFn(_arg, api) {
        const products = requestContext(api)?.get(catalog)

        return products ? { data: await products.list() } : serverOnly(api)
      },
    }),
    getProduct: build.query<Product, string>({
      async queryFn(id, api) {
        const products = requestContext(api)?.get(catalog)
        if (!products) return serverOnly(api)

        const product = await products.find(id)
        return product ? { data: product } : { error: { status: 404 } }
      },
    }),
  }),
})
