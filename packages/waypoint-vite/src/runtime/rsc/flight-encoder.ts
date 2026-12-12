import type { RenderLifetime, ReportFailure } from '@reduxjs/waypoint/internal/server'

import type { ComponentContent, DocumentContent, FlightDelivery, FlightDestination } from '../shared/flight-model'
import type { StateUpdates } from '../shared/state-updates'

import { renderToReadableStream } from '@vitejs/plugin-rsc/rsc/server'

// Flight sends this digest in place of a server exception. SSR may observe that same failure while decoding the stream.
const flightErrorDigest = 'waypoint-document'

export function isReportedFlightError(error: unknown) {
  return error instanceof Error && 'digest' in error && error.digest === flightErrorDigest
}

export function encodeFlight(
  model: DocumentContent | FlightDestination | FlightDelivery | ComponentContent,
  signal: AbortSignal,
  report: ReportFailure,
  onClientReference?: (reference: { id: string }) => void,
) {
  // Each serialized error reaches the client with this digest. `onClientReference` is an experimental plugin-rsc option
  // that reports each client reference as Flight sends it.
  return renderToReadableStream(
    model,
    {
      signal,
      onError(error: unknown) {
        // Flight gives us no path to the value. A page can mix routes, components and Redux state in one stream.
        // Only the standalone component handler knows which file its content stream belongs to.
        if (!signal.aborted) report(error, { phase: 'render' })
        return flightErrorDigest
      },
    },
    onClientReference && { onClientReference },
  )
}

/**
 * Send content and Redux updates as two streams in one Flight response. Keep sending updates until Flight
 * finishes encoding the last loader field, since deferred work can still dispatch.
 */
export function encodeDelivery(
  renderContent: () => ReadableStream<Uint8Array>,
  updates: StateUpdates,
  lifetime: RenderLifetime,
  onContentEnd?: () => void,
) {
  const { signal, report } = lifetime
  const content = new TransformStream<Uint8Array, Uint8Array>()

  function finish() {
    signal.removeEventListener('abort', finish)
    updates.close()
    onContentEnd?.()
  }

  signal.addEventListener('abort', finish, { once: true })

  try {
    void renderContent().pipeTo(content.writable, { signal }).then(finish, finish)

    return encodeFlight({ content: content.readable, updates: updates.stream }, signal, report)
  } catch (error) {
    finish()
    throw error
  }
}
