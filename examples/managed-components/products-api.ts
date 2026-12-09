import type { BaseQueryApi } from '@reduxjs/toolkit/query'

import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query'
import { createContextKey } from '@reduxjs/waypoint'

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

/** The store's thunk extra argument. Only the stores of server requests have a catalog. */
export type ProductsExtra = { catalog: Catalog | undefined }

/** `SERVER_ONLY` answers a query that runs in the browser, which reads the entries that loaders delivered instead. */
export type ProductsError = { status: 404 } | { status: 'SERVER_ONLY'; error: string }

const catalogOf = (api: BaseQueryApi) => (api.extra as ProductsExtra).catalog

const serverOnly = (api: BaseQueryApi) => ({
  error: { status: 'SERVER_ONLY' as const, error: `"${api.endpoint}" runs only on the server.` },
})

export const productsApi = createApi({
  reducerPath: 'productsApi',
  baseQuery: fakeBaseQuery<ProductsError>(),
  endpoints: (build) => ({
    listProducts: build.query<ProductName[], void>({
      async queryFn(_arg, api) {
        const products = catalogOf(api)

        return products ? { data: await products.list() } : serverOnly(api)
      },
    }),
    getProduct: build.query<Product, string>({
      async queryFn(id, api) {
        const products = catalogOf(api)
        if (!products) return serverOnly(api)

        const product = await products.find(id)
        return product ? { data: product } : { error: { status: 404 } }
      },
    }),
  }),
})
