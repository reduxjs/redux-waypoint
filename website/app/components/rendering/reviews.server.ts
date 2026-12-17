import { delays } from './delays'

const reviews = new Map([
  [
    2,
    [
      { author: 'Mira Chen', rating: 5, text: 'I could almost smell the rain on those towers.' },
      { author: 'Sam Ortiz', rating: 4, text: 'I came for the chase and stayed for the city.' },
    ],
  ],
])

function sleep(delay: number) {
  // A browser can request the component directly, without using our delay control.
  if (!delays.includes(delay)) throw new Error('Unsupported review delay')

  return new Promise<void>((resolve) => setTimeout(resolve, delay))
}

// Excerpt
export async function getReviews(bookId: number, delay: number) {
  await sleep(delay)
  return reviews.get(bookId) ?? []
}
