import type { DestinationShell, FlightDestination, FlightDelivery, RefreshCheckpoint } from './model'
import type { ReceivedUpdates } from './state-updates'

import { refreshComponentsHeader } from '@reduxjs/waypoint/internal/selection'
import { createFromReadableStream } from '@vitejs/plugin-rsc/browser'

import { readComponentFrames } from './component-frames'
import { DocumentRequired, flightType } from './model'
import { collectModuleLoads } from './module-loads'
import { readStateUpdates } from './state-updates'

export interface Destination {
  url: URL
  refreshCheckpoint?: RefreshCheckpoint
  model: FlightDestination
  updates: ReceivedUpdates
  readComponent: ReturnType<typeof readComponentFrames>['read'] | undefined
}

/** Check that the Flight response describes the destination, including the final pathname after a redirect. */
function isDestinationFor(model: FlightDestination, url: URL) {
  return (
    model.route?.pathname === url.pathname &&
    typeof model.route.pattern === 'string' &&
    !!model.root &&
    !!model.changes?.slices &&
    typeof model.shell?.then === 'function'
  )
}

function isShell(shell: DestinationShell) {
  return Number.isInteger(shell?.through)
}

/** Wait for `work`, unless the visit ends first. */
async function untilAborted<T>(work: PromiseLike<T>, signal: AbortSignal) {
  signal.throwIfAborted()

  const waiting = new AbortController()
  const aborted = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true, signal: waiting.signal })
  })

  try {
    return await Promise.race([work, aborted])
  } finally {
    waiting.abort()
  }
}

/**
 * Fetch a destination and wait until React can show it. A navigation commits in one synchronous render, where content
 * that suspends hides everything up to the nearest Pending or Suspense boundary, which may be the whole document. So
 * wait for the server to render the destination's shell, then for the update frames that the server sent before it and
 * the client modules that Flight started loading meanwhile. The frames stay in the destination's buffer until it
 * commits. Content inside a boundary keeps streaming, and its fallback shows until it arrives.
 */
export async function fetchDestination(
  url: URL,
  signal: AbortSignal,
  revalidate = false,
  shownComponents?: string,
): Promise<Destination> {
  const moduleLoads = collectModuleLoads()

  try {
    const destination = await readDestination(url, signal, revalidate, shownComponents)

    const shell = await untilAborted(destination.model.shell, signal)
    if (!isShell(shell)) throw new Error('Unexpected Waypoint destination.')

    await untilAborted(Promise.all([destination.updates.arrived(shell.through), moduleLoads.settled()]), signal)

    return destination
  } finally {
    moduleLoads.stop()
  }
}

/**
 * Decode the destination shell first. Deferred content and slice updates still belong to this request. A refresh
 * names the loadable components the page shows, so the server renders them before the refresh commits.
 */
async function readDestination(
  url: URL,
  signal: AbortSignal,
  revalidate: boolean,
  shownComponents: string | undefined,
): Promise<Destination> {
  const headers: Record<string, string> = { Accept: flightType }
  if (revalidate) headers['X-Waypoint-Revalidate'] = '1'
  if (revalidate && shownComponents) headers[refreshComponentsHeader] = shownComponents

  const response = await fetch(url, {
    headers,
    // A refresh can't commit another address. A reload lets the document request follow the redirect.
    redirect: revalidate ? 'manual' : 'follow',
    signal,
    mode: 'same-origin',
    cache: 'no-store',
  })

  const finalUrl = response.redirected ? new URL(response.url) : url
  const mediaType = response.headers.get('Content-Type')?.split(';')[0]

  if (response.type === 'opaqueredirect' || (response.status >= 400 && response.status < 500)) {
    throw new DocumentRequired('Only a document request can present this response.')
  }

  if (!response.ok || mediaType !== flightType || !response.body) {
    throw new Error('Expected a Waypoint navigation response.')
  }

  const { content, updates: stream } = await createFromReadableStream<FlightDelivery>(response.body)
  if (!content?.getReader || !stream?.getReader) throw new Error('Unexpected Waypoint streams.')

  const updates = readStateUpdates(stream, signal)

  const model = await createFromReadableStream<FlightDestination>(content)
  if (!isDestinationFor(model, finalUrl)) throw new Error('Unexpected Waypoint destination.')

  const frames = model.components && readComponentFrames(model.components, signal, reportError)

  const destination = { url: finalUrl, model, updates, readComponent: frames?.read }
  if (!revalidate) return destination

  // Keep the current page visible until SSR has finished visiting the refreshed views
  // and their component frames have reached this browser. Unused loader fields may still stream.
  const checkpoint = await model.refreshCheckpoint
  if (!checkpoint?.changes?.slices || !checkpoint.state) throw new Error('The current page could not be refreshed.')

  await frames?.complete
  signal.throwIfAborted()

  return { ...destination, refreshCheckpoint: checkpoint }
}
