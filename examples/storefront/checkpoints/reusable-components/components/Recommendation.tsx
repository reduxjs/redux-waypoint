import { findProduct } from '../catalog.server'
import ProductCard from './ProductCard'

export type Inputs = { productId: string }

export async function loader({ props }: Component.LoaderArgs) {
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

export default function Recommendation({ data }: Component.Props) {
  return <ProductCard product={data.product} />
}
