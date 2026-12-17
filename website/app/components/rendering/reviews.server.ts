/** Keep the intentional wait in the independent request, outside the homepage loader. */
export async function getReviews(bookId: number) {
  if (bookId !== 2) throw new Error('Unknown book')

  await new Promise<void>((resolve) => setTimeout(resolve, 3000))

  return [
    { author: 'Mira Chen', rating: 5, text: 'I could almost smell the rain on those towers.' },
    { author: 'Sam Ortiz', rating: 4, text: 'I came for the chase and stayed for the city.' },
  ]
}
