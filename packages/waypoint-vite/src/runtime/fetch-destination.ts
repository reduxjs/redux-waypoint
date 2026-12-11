import type { DestinationShell, FlightDestination, FlightDelivery, RefreshCheckpoint } from './model'
import type { ReceivedUpdates } from './state-updates'

import { redirectHeader } from '@reduxjs/waypoint/internal/navigation'
import { refreshComponentsHeader } from '@reduxjs/waypoint/internal/selection'
import { createFromReadableStream } from '@vitejs/plugin-rsc/browser'

import { readComponentFrames } from './component-frames'
import { DocumentRequired, flightType, revalidateHeader } from './model'
import { clientModulesLoaded } from './module-loads'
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
  return Number.isInteger(shell?.through) && Array.isArray(shell.modules) && Array.isArray(shell.componentFrames)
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
 * wait for the updates, client modules and component frames SSR used to render the shell. Content inside a boundary
 * can keep streaming while the browser shows its fallback.
 */
export async function fetchDestination(
  url: URL,
  signal: AbortSignal,
  revalidate = false,
  shownComponents?: string,
): Promise<Destination> {
  const { frames, ...destination } = await readDestination(url, signal, revalidate, shownComponents)

  const shell = await untilAborted(destination.model.shell, signal)
  if (!isShell(shell) || (shell.componentFrames.length > 0 && !frames)) {
    throw new Error('Unexpected Waypoint destination.')
  }

  await untilAborted(
    Promise.all([
      destination.updates.arrived(shell.through),
      clientModulesLoaded(shell.modules),
      ...shell.componentFrames.map((key) => frames?.arrived(key)),
    ]),
    signal,
  )

  return { ...destination, readComponent: frames?.read }
}

/**
 * Follow Waypoint's visible redirects within this visit. An opaque HTTP redirect needs a document request
 * from the last known address so the browser can apply the rest of the chain, including its fragments.
 */
async function fetchPage(url: URL, headers: Record<string, string>, signal: AbortSignal, revalidate: boolean) {
  for (let redirects = 0; ; redirects++) {
    const response = await fetch(url, { headers, redirect: 'manual', signal, mode: 'same-origin', cache: 'no-store' })
    if (response.type === 'opaqueredirect' || response.redirected) {
      throw new DocumentRequired('The browser must follow the HTTP redirect.', url)
    }

    const location = response.headers.get(redirectHeader)
    if (response.status !== 204 || location === null) return { response, finalUrl: url }

    // Restart at the redirecting URL so the browser applies its policy before contacting the target.
    if (response.headers.has('Referrer-Policy')) {
      throw new DocumentRequired('The browser must apply the redirect referrer policy.', url)
    }

    // Refreshes keep their current URL. For navigations, use Fetch's limit of 20 redirects.
    if (revalidate || redirects === 20) throw new DocumentRequired('The page must follow the redirect.', url)

    const target = new URL(location, url)

    // URL.hash is empty for both an absent fragment and an explicit "#". Only the former inherits.
    if (!target.href.includes('#') && url.href.includes('#')) target.hash = url.hash || '#'

    if (!/^https?:$/.test(target.protocol) || target.username || target.password) {
      throw new DocumentRequired('The browser must handle the redirect.', url)
    }
    if (target.origin !== url.origin) throw new DocumentRequired('The redirect leaves the application.', target)

    url = target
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
) {
  const headers: Record<string, string> = { Accept: flightType }
  if (revalidate) headers[revalidateHeader] = '1'
  if (revalidate && shownComponents) headers[refreshComponentsHeader] = shownComponents

  const { response, finalUrl } = await fetchPage(url, headers, signal, revalidate)
  const mediaType = response.headers.get('Content-Type')?.split(';')[0]

  // A route can render its page with the status it chooses, such as a 404, so any Flight body is a destination. A
  // refresh doesn't follow a redirect, and a 4xx answer that isn't Flight, such as a loader's own 404 Response, can't
  // render in the page, so both need a document request, which runs the loaders again. Anything else is unexpected. A
  // navigation that fails that way also loads its URL as a document, but a refresh doesn't.
  if (mediaType !== flightType || !response.body) {
    if (response.status >= 400 && response.status < 500) {
      throw new DocumentRequired('Only a document request can present this response.', finalUrl)
    }

    throw new Error('Expected a Waypoint navigation response.')
  }

  const { content, updates: stream } = await createFromReadableStream<FlightDelivery>(response.body)
  if (!content?.getReader || !stream?.getReader) throw new Error('Unexpected Waypoint streams.')

  const updates = readStateUpdates(stream, signal)

  const model = await createFromReadableStream<FlightDestination>(content)
  if (!isDestinationFor(model, finalUrl)) throw new Error('Unexpected Waypoint destination.')

  const frames = model.components && readComponentFrames(model.components, signal, reportError)

  const destination = { url: finalUrl, model, updates, frames }
  if (!revalidate) return destination

  // Keep the current page visible until SSR has finished visiting the refreshed views
  // and their component frames have reached this browser. Unused loader fields may still stream.
  const checkpoint = await model.refreshCheckpoint
  if (!checkpoint?.changes?.slices || !checkpoint.state) throw new Error('The current page could not be refreshed.')

  await frames?.complete
  signal.throwIfAborted()

  return { ...destination, refreshCheckpoint: checkpoint }
}
