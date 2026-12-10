import type { NavigationController } from '@reduxjs/waypoint/internal/navigation'

import type {
  ComponentContent,
  ComponentEntry,
  ComponentLoads,
  DocumentStore,
  FlightDelivery,
  LoadedComponent,
} from './model'
import type { ReceivedUpdates } from './state-updates'

import { redirectHeader } from '@reduxjs/waypoint/internal/navigation'
import { componentHeader, componentPropsHeader, maxComponentHeaderLength } from '@reduxjs/waypoint/internal/selection'
import { createFromReadableStream } from '@vitejs/plugin-rsc/browser'

import { flightType } from './model'
import { isNavigating, isWebAddress } from './route-actions'
import { readStateUpdates } from './state-updates'

/** A promise for work whose result no page will show. React keeps the waiting render suspended until it's replaced. */
const abandoned = new Promise<never>(() => {})

/**
 * A view's fence fails with its response. React reads one promise per position, which rejects when the update stream
 * fails, so the component's error boundary shows its ErrorBoundary in place of a view that would wait forever.
 */
function fenceUpdates(received: ReceivedUpdates, failed: Promise<never>): LoadedComponent['updates'] {
  const waits = new Map<number, Promise<void>>()

  return {
    reached(position) {
      const pending = received.reached(position)
      if (!pending) return undefined

      let wait = waits.get(position)
      if (!wait) waits.set(position, (wait = Promise.race([pending, failed])))

      return wait
    },
  }
}

/** Wait until no Link or Back navigation is loading, or until `signal` aborts. */
async function navigationSettled(navigation: NavigationController, signal: AbortSignal) {
  while (isNavigating(navigation) && !signal.aborted) {
    await nextNavigationChange(navigation, signal)
    // Wait one more task, as the refresh that actions are owed does, so a navigation that fell back to a document load
    // has already handed the browser its address.
    await new Promise((resolve) => setTimeout(resolve))
  }
}

/** Resolve when the navigation state next changes, or when `signal` aborts. */
function nextNavigationChange(navigation: NavigationController, signal: AbortSignal) {
  return new Promise<void>((resolve) => {
    function changed() {
      unsubscribe()
      signal.removeEventListener('abort', changed)
      resolve()
    }

    const unsubscribe = navigation.subscribe(changed)
    signal.addEventListener('abort', changed, { once: true })
  })
}

/** Unique across deliveries, so a request boundary that a navigation keeps mounted starts over for the new request. */
let nextId = 0

/** One component request: what to ask for, its place in the delivery's order, its lifetime, and how it fails. */
type ComponentRequest = {
  file: string
  caller: string
  response: number
  signal: AbortSignal
  failed: Promise<never>
  fail: (error: unknown) => void
}

/** A request in the cache, and the lifetime that its delivery or a retry ends. */
type CachedRequest = { entry: ComponentEntry; lifetime: AbortController }

/**
 * Load managed components the server didn't render for this delivery. The cache lasts as long as its delivery: a
 * navigation or refresh that replaces the delivery aborts its requests, and their results and Redux updates never
 * reach the page that replaced it. A retry ends the request it replaces sooner, so none of that request's later update
 * frames reach the store. Equivalent props share one request, which runs to the end even if the component unmounts,
 * so a component that mounts again shows it without asking again.
 *
 * The delivery's own response is 0, and its component requests count up from 1 in the order they're sent. For each
 * RTK Query entry, a result from an earlier request never replaces one from a later request, whichever arrives first.
 *
 * A redirect from middleware moves the page only while its request is live. It waits for a Link or Back navigation
 * that is loading, and applies only if that navigation ends without leaving the page.
 */
export function createComponentLoads(
  store: DocumentStore,
  signal: AbortSignal,
  navigation: NavigationController,
): ComponentLoads {
  const requests = new Map<string, CachedRequest>()
  const listeners = new Set<() => void>()
  let version = 0
  let sent = 0

  // Requests go to the page that owns this delivery. During a Back or Forward, `location` can show the destination
  // before it replaces this page.
  const page = location.pathname + location.search
  // A navigation that commits replaces the visit before it ends this delivery. A refresh keeps it.
  const visit = navigation.currentVisit()

  /** Ask the page's URL for the component, then apply its RTK Query results as they arrive. */
  async function request(requested: ComponentRequest): Promise<LoadedComponent> {
    const { file, caller, response, signal: requestSignal, failed, fail } = requested
    const props = encodeURIComponent(caller)
    if (props.length > maxComponentHeaderLength) throw new Error(`The props for "${file}" are too large to send.`)

    const answer = await fetch(page, {
      headers: { Accept: flightType, [componentHeader]: encodeURIComponent(file), [componentPropsHeader]: props },
      signal: requestSignal,
      mode: 'same-origin',
      cache: 'no-store',
      // Waypoint names a redirect in a header. Any other redirect isn't an answer Waypoint sent.
      redirect: 'manual',
    })

    // Middleware may redirect, for example when the session ended. Like an action's redirect, it moves only the page
    // that asked, never a page that replaced this request's delivery. A navigation that is loading decides where the
    // user goes, so the redirect waits for it. If it ends without leaving the page, the redirect still applies.
    const redirect = answer.headers.get(redirectHeader)
    if (redirect !== null && isWebAddress(redirect)) {
      await navigationSettled(navigation, requestSignal)
      if (!requestSignal.aborted && navigation.currentVisit() === visit) navigation.navigate(redirect, false)

      return abandoned
    }

    const mediaType = answer.headers.get('Content-Type')?.split(';')[0]
    if (answer.status !== 200 || mediaType !== flightType || !answer.body) {
      throw new Error(`Managed component "${file}" failed to load (${answer.status}).`)
    }

    const { content, updates } = await createFromReadableStream<FlightDelivery>(answer.body)
    if (!content?.getReader || !updates?.getReader) throw new Error('Unexpected Waypoint streams.')

    // Apply results as soon as they arrive, so a view never waits for frames nobody is applying.
    const received = readStateUpdates(updates, requestSignal)
    void received.attachQueries(store, response, (error) => {
      reportError(error)
      fail(error)
    })

    const model = await createFromReadableStream<ComponentContent>(content)
    if (!model || !('component' in model)) throw new Error('Unexpected Waypoint component.')

    return { content: model.component, updates: fenceUpdates(received, failed) }
  }

  /** Start one request per component and props. Once the delivery ends, start none and show nothing new. */
  function load(file: string, caller: string): ComponentEntry {
    const key = JSON.stringify([file, caller])

    const cached = requests.get(key)
    if (cached) return cached.entry

    let fail!: (error: unknown) => void
    const failed = new Promise<never>((_, reject) => {
      fail = reject
    })
    void failed.catch(() => {})

    // A request ends with its delivery, or sooner when a retry replaces it.
    const lifetime = new AbortController()
    const requestSignal = AbortSignal.any([signal, lifetime.signal])

    const loaded = requestSignal.aborted
      ? abandoned
      : request({ file, caller, response: ++sent, signal: requestSignal, failed, fail }).catch((error: unknown) => {
          if (requestSignal.aborted) return abandoned
          throw error
        })

    const entry = { id: nextId++, loaded }
    requests.set(key, { entry, lifetime })

    return entry
  }

  /**
   * Load the component again if this failed request is still its current one, and end the failed request so none of
   * its later frames reach the store. Every occurrence then reads anew.
   */
  function retry(file: string, caller: string, failed: ComponentEntry) {
    const key = JSON.stringify([file, caller])
    const cached = requests.get(key)
    if (cached?.entry === failed) {
      requests.delete(key)
      cached.lifetime.abort()
    }

    version++
    for (const notify of listeners) notify()
  }

  return {
    load,
    retry,
    subscribe(listener: () => void) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    getVersion: () => version,
  }
}

/**
 * Count the loadable components the page shows. A refresh names them, so the server renders them with the refreshed
 * page and they don't load again after it commits.
 */
export function createShownComponents() {
  const shown = new Map<string, { file: string; caller: string; count: number }>()

  function show(file: string, caller: string) {
    const key = JSON.stringify([file, caller])
    const entry = shown.get(key) ?? { file, caller, count: 0 }
    entry.count++
    shown.set(key, entry)

    return () => {
      if (--entry.count === 0) shown.delete(key)
    }
  }

  /** Name as many shown components as fit in the header. The others load again once the refresh commits. */
  function refreshHeader() {
    const named: [string, string][] = []
    let header: string | undefined

    for (const { file, caller } of shown.values()) {
      const value = encodeURIComponent(JSON.stringify([...named, [file, caller]]))
      if (value.length > maxComponentHeaderLength) continue

      named.push([file, caller])
      header = value
    }

    return header
  }

  return { show, refreshHeader }
}
