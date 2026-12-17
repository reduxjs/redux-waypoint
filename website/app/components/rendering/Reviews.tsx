import type { ComponentLoaderArgs, ComponentProps, ErrorBoundaryProps } from '@reduxjs/waypoint'

import { getReviews } from './reviews.server'
import { ReviewsFailure, ReviewsList, ReviewsSkeleton } from './ReviewViews'

type Module = typeof import('./Reviews')
type Inputs = { bookId: number; run?: number }
type Props = ComponentProps<Module, Inputs>

// Excerpt
export function loader({ props }: ComponentLoaderArgs<Inputs>) {
  return { reviews: getReviews(props.bookId) }
}

export function Pending() {
  return <ReviewsSkeleton />
}

export default function Reviews({ data }: Props) {
  return <ReviewsList reviews={data.reviews} />
}
// End

export function ErrorBoundary({ retry }: ErrorBoundaryProps<Inputs>) {
  return <ReviewsFailure retry={retry} />
}
