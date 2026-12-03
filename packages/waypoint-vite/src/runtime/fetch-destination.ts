import type { FlightDestination, FlightNavigation } from './model'

import { createFromReadableStream } from '@vitejs/plugin-rsc/browser'

import { flightType } from './model'

export interface Destination {
  url: URL
  model: FlightDestination
  updates: FlightNavigation['updates']
}

/** Decode the destination shell first. Deferred content and slice updates still belong to this request. */
export async function fetchDestination(url: URL, signal: AbortSignal): Promise<Destination> {
  const response = await fetch(url, {
    headers: { Accept: flightType },
    signal,
    mode: 'same-origin',
    cache: 'no-store',
  })
  const final = response.redirected ? new URL(response.url) : url

  if (!response.ok || response.headers.get('Content-Type')?.split(';')[0] !== flightType || !response.body) {
    throw new Error('Expected a Waypoint navigation response.')
  }

  const { content, updates } = await createFromReadableStream<FlightNavigation>(response.body)

  if (!content?.getReader || !updates?.[Symbol.asyncIterator]) throw new Error('Unexpected Waypoint streams.')

  const model = await createFromReadableStream<FlightDestination>(content)

  if (
    model.route?.pathname !== final.pathname ||
    typeof model.route.pattern !== 'string' ||
    !model.root ||
    !model.changes ||
    !Array.isArray(model.modules)
  ) {
    throw new Error('Unexpected Waypoint destination.')
  }
  return { url: final, model, updates }
}
