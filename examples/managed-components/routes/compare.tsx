import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import { useState } from 'react'
import { z } from 'zod'

import ProductCard from '../components/ProductCard'
import { productsApi } from '../products-api'

type Module = typeof import('./compare')

/** `?products=kettle,toaster` names the products the server renders first. */
export const search = z.object({
  products: z
    .string()
    .default('kettle,toaster')
    .transform((list) => list.split(',').filter(Boolean)),
})

/** List the catalog's products on the server, for the buttons that add one. */
export function loader({ store }: LoaderArgs<Module, AppStore>) {
  const listing = store.dispatch(productsApi.endpoints.listProducts.initiate())

  return { listed: listing.then(() => {}) }
}

/** Read the list from the RTK Query cache. If the listing failed, the page still compares the products it has. */
export function select(state: AppState, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.listed)

  return { products: productsApi.endpoints.listProducts.select()(state).data ?? [] }
}

export default function Compare({ data, search }: RouteProps<Module>) {
  // The visitor's changes stay in this page's React state. The URL only chooses where they start.
  const [productIds, setProductIds] = useState(search.products)
  const addable = data.products.filter((product) => !productIds.includes(product.id))

  return (
    <>
      <p>
        Add a product:{' '}
        {addable.map((product) => (
          <button key={product.id} onClick={() => setProductIds([...productIds, product.id])}>
            {product.name}
          </button>
        ))}
      </p>
      <div className="cards">
        {productIds.map((productId) => (
          <div key={productId}>
            {/* A card the server didn't render loads on its own, with its own Pending view. */}
            <ProductCard productId={productId} />
            <button onClick={() => setProductIds(productIds.filter((id) => id !== productId))}>Remove</button>
          </div>
        ))}
      </div>
    </>
  )
}
