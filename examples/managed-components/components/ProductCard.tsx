import type {
  ComponentLoaderArgs,
  ComponentProps,
  ErrorBoundaryProps,
  PendingProps,
  SelectArgs,
} from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import { productsApi } from '../products-api'

type Module = typeof import('./ProductCard')
type Inputs = { productId: string }

/**
 * Look the product up through RTK Query. The lookup runs on the server, also for a card that the browser loads, and the
 * browser receives the cache entry that it settles.
 */
export function loader({ props, store }: ComponentLoaderArgs<Inputs, AppStore>) {
  // The browser can request a card directly, so check its input before querying the catalog.
  if (typeof props.productId !== 'string' || !props.productId) throw new Error('Invalid product ID')

  const lookup = store.dispatch(productsApi.endpoints.getProduct.initiate(props.productId))

  // Unwrapping rejects when the product doesn't exist, so the card shows its ErrorBoundary.
  return { loaded: lookup.unwrap().then(() => {}) }
}

/** Wait for the lookup, then read the product from the RTK Query cache. */
export function select(state: AppState, { props, loaderData, read }: SelectArgs<Module, Inputs>) {
  read(loaderData.loaded)

  return { product: productsApi.endpoints.getProduct.select(props.productId)(state).data }
}

/** Shown in this card's place while its own lookup is pending. Other cards stay as they are. */
export function Pending({ productId }: PendingProps<Inputs>) {
  return (
    <p className="card" role="status">
      Loading {productId}…
    </p>
  )
}

export function ErrorBoundary({ productId }: ErrorBoundaryProps<Inputs>) {
  return (
    <p className="card" role="alert">
      There's no product named {productId}.
    </p>
  )
}

export default function ProductCard({ data }: ComponentProps<Module, Inputs>) {
  const { product } = data
  // The lookup succeeded, so the cache has the product. Without it, the card would have shown its ErrorBoundary.
  if (!product) return null

  return (
    <article className="card">
      <h3>{product.name}</h3>
      <dl>
        <dt>Price</dt>
        <dd>${product.price}</dd>
        <dt>Power</dt>
        <dd>{product.watts} W</dd>
        <dt>Capacity</dt>
        <dd>{product.capacity}</dd>
      </dl>
    </article>
  )
}
