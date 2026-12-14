import type { ComponentLoaderArgs, ComponentProps } from '@reduxjs/waypoint'

import { findProduct } from '../catalog.server'
import ProductCard from './ProductCard'

type Module = typeof import('./Recommendation')
type Inputs = { productId: string }

export async function loader({ props }: ComponentLoaderArgs<Inputs>) {
  if (typeof props.productId !== 'string' || !props.productId) throw new Error('Missing product ID')
  const product = await findProduct(props.productId)
  if (!product) throw new Error('Unknown recommendation')
  return { product }
}

export function Pending() {
  return <li role="status">Finding gear…</li>
}

export function ErrorBoundary() {
  return <li>Recommendation unavailable.</li>
}

export default function Recommendation({ data }: ComponentProps<Module, Inputs>) {
  return <ProductCard product={data.product} />
}
