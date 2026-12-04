import type { FlightDestination, FlightDelivery } from './model'

import { createFromReadableStream } from '@vitejs/plugin-rsc/browser'

import { readComponentFrames } from './component-frames'
import { flightType } from './model'

export interface Destination {
  url: URL
  model: FlightDestination
  updates: FlightDelivery['updates']
  readComponent: ReturnType<typeof readComponentFrames> | undefined
}

/** Check that the Flight response describes the destination, including the final pathname after a redirect. */
function isDestinationFor(model: FlightDestination, url: URL) {
  return (
    model.route?.pathname === url.pathname &&
    typeof model.route.pattern === 'string' &&
    !!model.root &&
    !!model.changes &&
    Array.isArray(model.modules)
  )
}

/** Decode the destination shell first. Deferred content and slice updates still belong to this request. */
export async function fetchDestination(url: URL, signal: AbortSignal): Promise<Destination> {
  const response = await fetch(url, {
    headers: { Accept: flightType },
    signal,
    mode: 'same-origin',
    cache: 'no-store',
  })

  const finalUrl = response.redirected ? new URL(response.url) : url
  const mediaType = response.headers.get('Content-Type')?.split(';')[0]

  if (!response.ok || mediaType !== flightType || !response.body) {
    throw new Error('Expected a Waypoint navigation response.')
  }

  const { content, updates } = await createFromReadableStream<FlightDelivery>(response.body)
  if (!content?.getReader || !updates?.getReader) throw new Error('Unexpected Waypoint streams.')

  const model = await createFromReadableStream<FlightDestination>(content)
  if (!isDestinationFor(model, finalUrl)) throw new Error('Unexpected Waypoint destination.')

  const readComponent = model.components && readComponentFrames(model.components, signal, reportError)

  return { url: finalUrl, model, updates, readComponent }
}
