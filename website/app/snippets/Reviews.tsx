import type {
  ComponentLoaderArgs,
  ComponentProps,
} from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

type Module = typeof import('./Reviews')
type Inputs = { bookId: string }

declare function getReviews(id: string): Promise<string[]>
declare function ReviewsList(props: {
  reviews: string[]
}): ReactNode

// Excerpt
export function loader({ props }: ComponentLoaderArgs<Inputs>) {
  return { reviews: getReviews(props.bookId) }
}

export function Pending() {
  return <p>Loading reviews…</p>
}

export default function Reviews({
  data,
}: ComponentProps<Module, Inputs>) {
  return <ReviewsList reviews={data.reviews} />
}
