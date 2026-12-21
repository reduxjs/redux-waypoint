import { getReviews } from './reviews.server'
import { ReviewsFailure, ReviewsList, ReviewsSkeleton } from './ReviewViews'

// Excerpt
export type Inputs = { bookId: number; delay: number; run?: number }

export function loader({ props }: Component.LoaderArgs) {
  const { bookId, delay } = props
  return { reviews: getReviews(bookId, delay) }
}

export function Pending() {
  return <ReviewsSkeleton />
}

export default function Reviews({ data }: Component.Props) {
  return <ReviewsList reviews={data.reviews} />
}
// End

export function ErrorBoundary({ retry }: Component.ErrorBoundaryProps) {
  return <ReviewsFailure retry={retry} />
}
