import {
  action,
  type ErrorBoundaryProps,
  Link,
  type LoaderArgs,
  response,
  type RouteProps,
  type SelectArgs,
} from '@reduxjs/waypoint'
import { Suspense, use, useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'

import { findProduct } from '../catalog.server'
import Recommendation from '../components/Recommendation'
import { loadReviews } from '../reviews.server'
import { shopper } from '../session.server'
import { viewed } from '../store'

type Module = typeof import('./product')

export async function loader({ params }: LoaderArgs<Module>) {
  const product = params.productId && (await findProduct(params.productId))
  if (!product) return response({ product: null }, { status: 'not_found' })

  return { product, feedback: loadReviews(product.id) }
}

export function select(_state: unknown, { loaderData }: SelectArgs<Module>) {
  return { product: loaderData.product }
}

function Reviews({ feedback }: { feedback: ReturnType<typeof loadReviews> }) {
  const { reviews, failed } = use(feedback)
  if (failed) return <p role="alert">Reviews are unavailable. Reload to try again.</p>
  if (!reviews.length) return <p>No reviews yet.</p>

  return (
    <div className="reviews">
      {reviews.map((review) => (
        <blockquote key={review.author}>
          <p>{review.text}</p>
          <footer>
            {review.author} · {review.rating} out of 5
          </footer>
        </blockquote>
      ))}
    </div>
  )
}

export const actions = {
  add: action({
    async handler(quantity: number, { params, context }) {
      const product = params.productId && (await findProduct(params.productId))
      if (!product) return response({ issues: [{ message: 'Unknown product.' }] }, { status: 'unprocessable_content' })

      const { cart } = context.get(shopper)
      const current = cart.get(product.id) ?? 0
      if (!Number.isInteger(quantity) || quantity < 1) {
        const issues = [{ message: 'Choose a positive whole number.' }]
        return response({ issues }, { status: 'unprocessable_content' })
      }
      if (current + quantity > product.inventory) {
        return response(
          { issues: [{ message: 'Only ' + product.inventory + ' available. Already in your cart: ' + current }] },
          { status: 'unprocessable_content' },
        )
      }

      cart.set(product.id, current + quantity)
    },
  }),
}

export function ErrorBoundary({ retry }: ErrorBoundaryProps<Module>) {
  return (
    <main className="page" role="alert">
      <h1>We couldn't load this product.</h1>
      <div className="actions">
        {retry && <button onClick={retry}>Try again</button>}
        <Link to="/products">Browse other gear</Link>
      </div>
    </main>
  )
}

const price = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })

export default function ProductPage({ data, loaderData, actions }: RouteProps<Module>) {
  const dispatch = useDispatch()
  const id = data.product?.id

  useEffect(() => {
    if (id) dispatch(viewed(id))
  }, [dispatch, id])

  const [message, setMessage] = useState('')

  async function addOne() {
    try {
      const result = await actions.add(1)
      if (result.status === 'invalid') {
        setMessage(result.issues[0]?.message ?? 'Check the quantity.')
      } else if (result.status === 'failed') {
        setMessage('The change failed. Refresh your cart before trying again.')
      } else if (result.status === 'success') {
        setMessage('Added to cart.')
      }
    } catch {
      setMessage('No answer arrived. Check your cart before trying again.')
    }
  }

  const { product } = data
  if (!product) {
    return (
      <main className="page">
        <title>Product not found</title>
        <h1>Product not found</h1>
        <Link to="/products">Back to catalog</Link>
      </main>
    )
  }

  return (
    <main className="page">
      <title>{product.name}</title>
      <Link to="/products">Back to catalog</Link>
      <article className="detail">
        <img src={product.image} alt="" width="240" height="200" />
        <div>
          <p>{product.category}</p>
          <h1>{product.name}</h1>
          <p className="price">{price.format(product.priceCents / 100)}</p>
          <p>{product.description}</p>
          <p>{product.inventory > 0 ? 'In stock' : 'Out of stock'}</p>
          <button disabled={!product.inventory} onClick={addOne}>
            Add to cart
          </button>
          <p role="status">{message}</p>
        </div>
      </article>
      <h2>Customer reviews</h2>
      <Suspense fallback={<p role="status">Loading reviews…</p>}>
        {loaderData.feedback && <Reviews feedback={loaderData.feedback} />}
      </Suspense>

      <h2>Pairs well with</h2>
      <ul className="products">
        <Recommendation productId={product.id === 'firefly' ? 'alder-2' : 'firefly'} />
        <Recommendation productId={product.id === 'alder-mug' ? 'eddy-flask' : 'alder-mug'} />
      </ul>
    </main>
  )
}
