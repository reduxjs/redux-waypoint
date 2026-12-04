import type { FlightDestination, FlightDelivery } from './model'

import { createFromReadableStream } from '@vitejs/plugin-rsc/browser'

import { readComponentFrames } from './component-frames'
import { flightType } from './model'

export interface Destination {
  url: URL
  model: FlightDestination
  updates: FlightDelivery['updates']
  readComponent: ReturnType<typeof readComponentFrames>['read'] | undefined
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
export async function fetchDestination(url: URL, signal: AbortSignal, revalidate = false): Promise<Destination> {
  const response = await fetch(url, {
    headers: revalidate ? { Accept: flightType, 'X-Waypoint-Revalidate': '1' } : { Accept: flightType },
    redirect: revalidate ? 'error' : 'follow',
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

  const frames = model.components && readComponentFrames(model.components, signal, reportError)

  // Keep the current page visible until SSR has finished visiting the refreshed views
  // and their component frames have reached this browser. Unused loader fields may still stream.
  if (revalidate) {
    if ((await model.refreshReady) !== true) throw new Error('The current page could not be refreshed.')
    await frames?.complete
    signal.throwIfAborted()
  }

  return { url: finalUrl, model, updates, readComponent: frames?.read }
}
