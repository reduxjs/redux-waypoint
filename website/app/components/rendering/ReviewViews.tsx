import type { getReviews } from './reviews.server'

import { createContext, useContext, useLayoutEffect } from 'react'

// During a refresh, Waypoint also renders visible reviews outside the demo's timer provider.
export const ReviewContext = createContext<{
  loaded: (count: number) => void
  failed: () => void
  retry: (retry: () => void) => void
} | null>(null)

export function ReviewsSkeleton() {
  return (
    <div className="reviews-skeleton" aria-hidden="true">
      <div />
      <div />
    </div>
  )
}

/** Stop the clock when Waypoint commits the view with its resolved data. */
export function ReviewsList({ reviews }: { reviews: Awaited<ReturnType<typeof getReviews>> }) {
  const loaded = useContext(ReviewContext)?.loaded
  useLayoutEffect(() => loaded?.(reviews.length), [loaded, reviews.length])

  return (
    <ul className="review-list">
      {reviews.map(({ author, rating, text }) => (
        <li key={author}>
          <div>
            <strong>{author}</strong>
            <span role="img" aria-label={`${rating} out of 5 stars`}>
              {'★'.repeat(rating)}
              {'☆'.repeat(5 - rating)}
            </span>
          </div>
          <p>{text}</p>
        </li>
      ))}
    </ul>
  )
}

export function ReviewsFailure({ retry }: { retry: (() => void) | undefined }) {
  const { failed, retry: restart } = useContext(ReviewContext) ?? {}
  useLayoutEffect(() => failed?.(), [failed])

  return (
    <div className="reviews-error" role="alert">
      <p>We couldn’t load the reviews.</p>
      {retry && (
        <button type="button" onClick={restart ? () => restart(retry) : retry}>
          Retry
        </button>
      )}
    </div>
  )
}
