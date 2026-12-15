import { listReviews } from './catalog.server'

export async function loadReviews(id: string) {
  try {
    return { reviews: await listReviews(id), failed: false }
  } catch (error) {
    console.error(error)
    return { reviews: [], failed: true }
  }
}
