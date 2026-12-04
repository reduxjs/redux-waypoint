import type { NavigationAction, NavigationController, NavigationState } from '@reduxjs/waypoint/internal/navigation'
import type { MouseEvent, ReactNode } from 'react'

import type { Destination } from './fetch-destination'
import type { DocumentStore } from './model'
import type { HistoryEntry } from './navigation-history'

import { startDelivery } from '@reduxjs/waypoint/internal/hydration'
import { idleNavigation } from '@reduxjs/waypoint/internal/navigation'
import { flushSync } from 'react-dom'

import { fetchDestination } from './fetch-destination'
import { navigationHistory } from './navigation-history'
import { receiveStateUpdates } from './state-updates'

interface Visit {
  url: URL
  action: NavigationAction
  /** The entry a traversal returns to. */
  target: HistoryEntry | undefined
  /** Cancels the Flight request. Once the visit commits, it bounds the delivery's lifetime instead. */
  request: AbortController
}

/** The URL's path and query string, without its origin or fragment. */
function pathAndSearch(url: URL) {
  return url.pathname + url.search
}

/** Load the URL as a browser document navigation, optionally replacing the current history entry. */
function openDocument(url: URL, replace: boolean) {
  if (replace) location.replace(url)
  else location.assign(url)
}

/** Keep fragment handling, credentials and cross-origin destinations with the browser. */
function needsDocument(href: string, url: URL) {
  return (
    href.includes('#') ||
    url.origin !== location.origin ||
    !/^https?:$/.test(url.protocol) ||
    !!(url.username || url.password)
  )
}

/** Modified and non-primary clicks keep their browser behavior, such as opening a new tab. */
function isPlainPrimaryClick(event: MouseEvent<HTMLAnchorElement>) {
  return event.cancelable && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

/** Link attributes that only a browser navigation honors, and the conventional rel="external" opt-out. */
function hasNativeLinkBehavior(link: HTMLAnchorElement) {
  return (
    ['ping', 'referrerpolicy', 'attributionsrc'].some((name) => link.hasAttribute(name)) ||
    link.relList.contains('external') ||
    link.relList.contains('noreferrer')
  )
}

/**
 * Pending requests own no visible content. The committed stream stays live until
 * its replacement commits, including while the browser prepares a history traversal.
 */
export function createNavigationController(
  store: DocumentStore,
  show: (root: ReactNode) => void,
  initialDelivery: AbortController,
) {
  const history = navigationHistory()
  const listeners = new Set<() => void>()

  let state = idleNavigation
  let pending: Visit | undefined
  let activeDelivery = initialDelivery

  /** Replace the navigation state and notify subscribers. */
  function publish(next: NavigationState) {
    state = next
    for (const notify of listeners) notify()
  }

  /** Start a pending visit and publish its loading state, aborting the previous pending request. */
  function beginVisit(url: URL, action: NavigationAction, target?: HistoryEntry): Visit {
    pending?.request.abort()

    const visit = { url, action, target, request: new AbortController() }
    pending = visit
    publish({ state: 'loading', destination: pathAndSearch(url) + url.hash, action })

    return visit
  }

  /** Abort the visit and return to idle, unless it is no longer the pending one. */
  function cancelPending(visit = pending) {
    if (!visit || visit !== pending) return

    visit.request.abort()
    pending = undefined
    publish(idleNavigation)
  }

  /**
   * History, the Redux delivery and the new root commit together in one synchronous React update.
   * A failed commit falls back to a document navigation unless a newer visit has superseded it.
   */
  function commitDestination(visit: Visit, { url, model, updates }: Destination) {
    const { action, target, request } = visit
    if (pending !== visit || request.signal.aborted) return

    history.rememberScroll()
    const previousDelivery = activeDelivery
    const delivery = startDelivery(model.route, model.changes)

    try {
      flushSync(() => {
        history.commit(url, action, target)
        activeDelivery = request
        pending = undefined

        store.dispatch(delivery)
        if (store.getState().waypoint.delivery?.id !== delivery.meta) {
          throw new Error('The application store did not accept the destination.')
        }

        // Middleware can start a new visit during dispatch. Keep its loading state.
        if (!pending) publish(idleNavigation)
        show(model.root)
      })

      history.scroll(action)
    } catch {
      recoverFailedCommit()
      return
    }

    previousDelivery.abort()
    receiveUpdates()

    /** Abort the failed visit and load its URL as a document, unless a newer visit superseded it. */
    function recoverFailedCommit() {
      // The visit only becomes the active delivery after its history entry commits.
      const historyMoved = activeDelivery === request
      const superseded = request.signal.aborted || (pending !== undefined && pending !== visit)

      request.abort()
      if (pending === visit) pending = undefined
      if (historyMoved) previousDelivery.abort()

      // Middleware may have forwarded the Redux action before throwing. The aborted
      // reader releases the stream and finishes that delivery if the store accepted it.
      receiveUpdates()

      if (!superseded) {
        publish(idleNavigation)
        openDocument(url, historyMoved || action !== 'push')
      }
    }

    /** Apply the destination's streamed state updates until the visit's request is aborted. */
    function receiveUpdates() {
      void receiveStateUpdates(store, updates, delivery.meta, request.signal).catch((error: unknown) => {
        if (!request.signal.aborted) reportError(error)
      })
    }
  }

  /** Load the visit as a document instead, unless the address has moved on since it started. */
  function recoverFailedLoad(visit: Visit, startingHref?: string) {
    if (pending !== visit) return

    cancelPending(visit)
    if (startingHref === undefined || location.href === startingHref) {
      openDocument(visit.url, visit.action !== 'push')
    }
  }

  /** Fetch the URL's destination and commit it, unless the address has changed in the meantime. */
  async function navigateTo(url: URL, action: NavigationAction, target?: HistoryEntry) {
    const startingHref = location.href
    const visit = beginVisit(url, action, target)

    try {
      const destination = await fetchDestination(url, visit.request.signal)

      if (location.href === startingHref) commitDestination(visit, destination)
      else cancelPending(visit)
    } catch {
      recoverFailedLoad(visit, startingHref)
    }
  }

  const controller: NavigationController = {
    /** Register a navigation state listener and return its unsubscribe function. */
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    getSnapshot: () => state,

    /** Navigate to an href on the client, or as a document when the browser must handle it. */
    navigate(href, replace) {
      const url = new URL(href, location.href)

      if (needsDocument(href, url)) {
        history.rememberScroll()
        cancelPending()
        openDocument(url, replace)
        return
      }

      void navigateTo(url, replace ? 'replace' : 'push')
    },

    /** Take over a plain Link click to a client destination, leaving all others to the browser. */
    follow(event, href, replace) {
      if (!isPlainPrimaryClick(event)) return

      const link = event.currentTarget
      const target = link.getAttribute('target') ?? document.querySelector('base[target]')?.getAttribute('target')

      // Downloads and other browsing contexts leave this document as it is.
      if (link.hasAttribute('download') || (target && target.toLowerCase() !== '_self')) return

      const url = new URL(link.href)

      // Explicit targets, document-only destinations and native anchor features stay browser navigations.
      if (target != null || needsDocument(href, url) || hasNativeLinkBehavior(link)) {
        history.rememberScroll()
        cancelPending()
        return
      }

      event.preventDefault()
      void navigateTo(url, replace ? 'replace' : 'push')
    },
  }

  /** Attach history, traversal and page-exit handling until the returned cleanup runs. */
  function mount() {
    const mounted = new AbortController()
    const { signal } = mounted
    history.mount(signal)

    // Set from an intercepted traversal's precommit until its handler, which commits it instead of popstate.
    let intercepted: HistoryEntry | undefined

    /** Follow a traversal the Navigation API did not intercept, after the browser has moved the address. */
    function popstate() {
      const target = history.traversedEntry()
      const url = new URL(location.href)
      const { current } = history

      const alreadyCurrent = url.href === current.url.href && target?.key === current.key
      if (intercepted || alreadyCurrent) return

      const fragmentOnly = pathAndSearch(url) === pathAndSearch(current.url) && url.hash !== current.url.hash

      if (fragmentOnly) {
        // hashchange runs after the browser has scrolled to its fragment.
        cancelPending()
      } else if (target) {
        void navigateTo(url, 'traverse', target)
      } else {
        cancelPending()
        location.reload()
      }
    }

    /**
     * Cancellable traversals can keep the old address and content together until Flight
     * is ready. Other browsers notify us in popstate after they have moved the address.
     */
    function beforeTraversal(event: NavigateEvent) {
      const target = history.interceptableTraversal(event)
      if (!target) return

      const visit = beginVisit(target.url, 'traverse', target)
      let prepared: Destination | undefined

      /** Cancel this traversal's visit when the browser abandons the navigation. */
      const abort = () => {
        if (intercepted === target) intercepted = undefined
        cancelPending(visit)
      }

      event.signal.addEventListener('abort', abort, { once: true })

      event.intercept({
        scroll: 'manual',
        focusReset: 'manual',
        /** Fetch the destination before the browser commits the traversal to its entry. */
        async precommitHandler() {
          try {
            prepared = await fetchDestination(visit.url, visit.request.signal)
            visit.request.signal.throwIfAborted()
          } catch (error) {
            if (visit.request.signal.aborted) throw error
            // Let the browser enter the requested entry first, then load its document.
          }
          intercepted = target
        },
        /** Commit the prepared destination after the traversal, or load the entry as a document. */
        async handler() {
          intercepted = undefined
          event.signal.removeEventListener('abort', abort)
          if (prepared) commitDestination(visit, prepared)
          else recoverFailedLoad(visit)
        },
      })
    }

    /** Cancel the pending visit and retire the active delivery when the page hides or navigation unmounts. */
    function leave() {
      cancelPending()
      activeDelivery.abort()
    }

    window.navigation?.addEventListener('navigate', beforeTraversal, { signal })
    window.addEventListener('popstate', popstate, { signal })
    window.addEventListener('pagehide', leave, { signal })

    return () => {
      mounted.abort()
      leave()
    }
  }

  return { controller, mount }
}
