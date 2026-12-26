import { visits } from './state.server'

// Only the server layout's view imports this file.
visits.views++

export let version = 0

export function updateHeading() {
  version++
}

export async function getConfig(this: void) {
  if (this !== undefined) throw new Error('Expected a bare function call.')
  return { title: 'Reports' }
}
