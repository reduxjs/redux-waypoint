import type { getReviews } from './reviews.server'

import { createContext, useContext, useLayoutEffect, useState } from 'react'

type Reviews = Awaited<ReturnType<typeof getReviews>>

export const ReviewContext = createContext<{
  run: number | undefined
  saved: boolean
  loaded: (reviews: Reviews) => void
  failed: () => void
  retry: (retry?: () => void) => void
} | null>(null)

export function SaveButton({ bookId }: { bookId: number }) {
  const { saved } = useContext(ReviewContext)!

  // A visitor’s choice takes precedence over simulated saves, even on replay.
  const [choice, setChoice] = useState<boolean>()
  const pressed = choice ?? saved

  return (
    <button
      type="button"
      className="save-book"
      value={bookId}
      aria-pressed={pressed}
      data-demo-save={choice === undefined && saved}
      onClick={() => setChoice(!pressed)}
    >
      <svg
        viewBox="0 0 20 20"
        width="17"
        height="17"
        aria-hidden="true"
        fill={pressed ? 'currentColor' : 'none'}
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinejoin="round"
      >
        <path d="M4 2h12v16l-6-4-6 4Z" />
      </svg>
      {pressed ? 'Saved' : 'Save to list'}
    </button>
  )
}

export function ReviewsSkeleton() {
  return (
    <div className="reviews-skeleton" aria-hidden="true">
      <div />
      <div />
    </div>
  )
}

/** Report the actual commit, including time spent resolving the loader’s promise field. */
export function ReviewsList({ reviews }: { reviews: Reviews }) {
  const { loaded } = useContext(ReviewContext)!
  useLayoutEffect(() => loaded(reviews), [loaded, reviews])

  return (
    <>
      <ReviewsSkeleton />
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
    </>
  )
}

export function ReviewsFailure({ retry }: { retry: (() => void) | undefined }) {
  const { failed, retry: restart } = useContext(ReviewContext)!
  useLayoutEffect(failed, [failed])

  return (
    <div className="reviews-error" role="alert">
      <p>We couldn’t load the reviews.</p>
      <button type="button" onClick={() => restart(retry)}>
        Retry
      </button>
    </div>
  )
}
