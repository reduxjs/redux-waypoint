import { createApi, fakeBaseQuery } from '@reduxjs/toolkit/query'

export type Product = { id: string; name: string; price: number; watts: number; capacity: string }

/**
 * The sample catalog. The store, and so this API, runs in the browser too, which means the endpoint's `queryFn` can't
 * import a `.server` module. A real application would query a product service with `fetchBaseQuery` instead.
 */
export const products: readonly Product[] = [
  { id: 'kettle', name: 'Kettle', price: 39, watts: 2200, capacity: '1.7 L' },
  { id: 'toaster', name: 'Toaster', price: 49, watts: 900, capacity: '2 slices' },
  { id: 'blender', name: 'Blender', price: 89, watts: 1000, capacity: '1.5 L' },
  { id: 'coffee-maker', name: 'Coffee maker', price: 129, watts: 1450, capacity: '12 cups' },
]

export const productsApi = createApi({
  reducerPath: 'productsApi',
  baseQuery: fakeBaseQuery<{ status: number }>(),
  endpoints: (build) => ({
    getProduct: build.query<Product, string>({
      queryFn(id) {
        const product = products.find((product) => product.id === id)
        return product ? { data: product } : { error: { status: 404 } }
      },
    }),
  }),
})
