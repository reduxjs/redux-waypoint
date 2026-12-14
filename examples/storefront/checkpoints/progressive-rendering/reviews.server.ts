import { setTimeout as wait } from 'node:timers/promises'

import { listReviews } from './catalog.server'

export async function loadReviews(id: string) {
  await wait(900)
  try {
    return { reviews: await listReviews(id), failed: false }
  } catch (error) {
    console.error(error)
    return { reviews: [], failed: true }
  }
}
