import type { NavigationAction, NavigationController, NavigationState } from '@reduxjs/waypoint/internal/navigation'

import type { Delivery } from '../shared/delivery'
import type { DocumentStore } from '../shared/flight-model'
import type { Destination } from './fetch-destination'
import type { HistoryEntry } from './navigation-history'

import { deliverChanges, deliveryIdOf, refreshDelivery, startDelivery } from '@reduxjs/waypoint/internal/hydration'
import { idleNavigation } from '@reduxjs/waypoint/internal/navigation'
import { flushSync } from 'react-dom'

import { DocumentRequired } from '../shared/flight-model'
import { createActionLedger } from './action-ledger'
import { fetchDestination } from './fetch-destination'
import { getFormNavigation } from './get-form-navigation'
import { isFragmentOf, linkNavigation, loadsDocument, usesNativeNavigation } from './link-policy'
import { navigationHistory } from './navigation-history'
import { presentPage } from './navigation-presentation'

interface Visit {
  url: URL
  action: NavigationAction | 'revalidate'
  /** The existing history entry for a Back or Forward visit. */
  target: HistoryEntry | undefined
  /** Abort the pending Flight fetch and stop reading its updates, including after the visit commits. */
  abortController: AbortController
  /**
   * How many action answers that refresh the page had arrived when the visit started. The server rendered it after
   * each of their changes.
   */
  actionCheckpoint: number
}

/**
 * A pending visit owns no visible content. The committed stream stays live until
 * its replacement commits, including while the browser prepares a history traversal.
 */
export function createNavigationController(
  store: DocumentStore,
  show: (delivery: Delivery, pageIdentity: object) => void,
  initialDeliveryController: AbortController,
  shownComponents: () => string | undefined = () => undefined,
) {
  const history = navigationHistory()
  const listeners = new Set<() => void>()

  let state = idleNavigation
  let pending: Visit | undefined
  let activeDeliveryController = initialDeliveryController
  let fragmentWait: AbortController | undefined

  // The document's first page has no Visit. Each navigation that commits replaces it, and a refresh keeps it.
  let committedVisit: object = {}

  const actionLedger = createActionLedger(() => {
    // A pending visit gets the first chance to show the changes. Check again when it ends.
    if (!pending) void navigateTo(new URL(location.href), 'revalidate')
  })

  function publish(next: NavigationState) {
    state = next
    for (const notify of listeners) notify()
  }

  /** Cancel the previous pending fetch as soon as a newer visit starts. The current page stays visible. */
  function beginVisit(url: URL, action: Visit['action'], target?: HistoryEntry): Visit {
    fragmentWait?.abort()
    pending?.abortController.abort()

    const visit = {
      url,
      action,
      target,
      abortController: new AbortController(),
      actionCheckpoint: actionLedger.checkpoint,
    }
    pending = visit
    publish({ state: 'loading', destination: url.pathname + url.search + url.hash, action })

    return visit
  }

  /** Only the current pending visit can return navigation to idle. The page that stays may still owe a refresh. */
  function cancelPending(visit = pending) {
    if (!visit || visit !== pending) return

    visit.abortController.abort()
    pending = undefined
    publish(idleNavigation)
    actionLedger.scheduleRefresh()
  }

  /**
   * Hand a URL to the browser. A new document reads every answered change, so the page it replaces owes no refresh. A
   * URL that keeps this document, such as a fragment of this page, still leaves the page to refresh if an answer waits.
   */
  function openDocument(url: URL, replace: boolean) {
    if (loadsDocument(url)) actionLedger.settleAll()

    if (replace) location.replace(url)
    else location.assign(url)
  }

  /** Load this page's document again, which reads every answered change. */
  function reloadDocument() {
    actionLedger.settleAll()
    location.reload()
  }

  /** A fragment of the current address would only scroll. Put the intended entry in place before reloading. */
  function loadFallbackDocument(url: URL, replace: boolean) {
    if (!isFragmentOf(url, location.href)) {
      openDocument(url, replace)
      return
    }

    if (url.href !== location.href) history.commit(url, replace ? 'replace' : 'push')
    reloadDocument()
  }

  /**
   * Update the URL, Redux state, and React tree together so the new page sees its own route. The destination's shell
   * is ready, so this render shows it without hiding the page. If the commit fails, load the document unless a newer
   * visit has already started.
   */
  function commitDestination(
    visit: Visit,
    { url, route, changes, delivery, refreshCheckpoint }: Destination,
    scroll?: boolean,
  ) {
    const { action, target, abortController: visitController } = visit
    if (pending !== visit || visitController.signal.aborted) return

    const revalidating = action === 'revalidate'
    let storeAction: ReturnType<typeof startDelivery | typeof refreshDelivery>
    if (revalidating) {
      const current = store.getState().waypoint
      if (
        !refreshCheckpoint ||
        current.pathname !== route.pathname ||
        current.pattern !== route.pattern ||
        url.href !== visit.url.href
      ) {
        recoverFailedLoad(visit)
        return
      }
      storeAction = refreshDelivery(refreshCheckpoint.changes, refreshCheckpoint.state)
    } else {
      history.rememberScroll()
      storeAction = startDelivery(route, changes)
    }

    const previousDeliveryController = activeDeliveryController
    const previousUrl = history.current.url
    const previousFocus = document.activeElement
    let historyCommitted = false

    try {
      flushSync(() => {
        if (!revalidating) {
          history.commit(url, action, target)
          historyCommitted = true
          committedVisit = visit
        }
        activeDeliveryController = visitController
        pending = undefined

        // Query results apply before this check so the delivery sends one store notification. If the store rejects
        // the delivery, a navigation falls back to a document load. A refresh keeps the current page, and the query
        // results it applied stay cached without retention.
        deliverChanges(store, storeAction)
        if (store.getState().waypoint.delivery?.id !== deliveryIdOf(storeAction)) {
          throw new Error('The application store did not accept the destination.')
        }

        // Updates that arrived before the commit belong in its first render.
        attachUpdates()

        // Middleware can start a new visit during dispatch. Keep its loading state.
        if (!pending) publish(idleNavigation)
        show(delivery, committedVisit)
      })

      if (!revalidating && !pending && committedVisit === visit) {
        // Push/replace use the History API even in Navigation API browsers. Traversals in either mode
        // restore the entry's reading position after the same synchronous render.
        if (action === 'traverse') history.restoreScroll()

        fragmentWait = presentPage(previousUrl, url, action === 'traverse' ? false : scroll, previousFocus)
      }
    } catch {
      recoverFailedCommit()
      return
    }

    previousDeliveryController.abort()

    actionLedger.settleThrough(visit.actionCheckpoint)
    actionLedger.scheduleRefresh()

    /** If the commit failed partway through, cancel its stream before falling back to a full page load. */
    function recoverFailedCommit() {
      const superseded = visitController.signal.aborted || (pending !== undefined && pending !== visit)

      visitController.abort()
      if (pending === visit) pending = undefined

      // Middleware can throw after forwarding a refresh. The Redux delivery ID tells us whether it took effect.
      if (historyCommitted || store.getState().waypoint.delivery?.id === deliveryIdOf(storeAction)) {
        previousDeliveryController.abort()
      } else if (revalidating) {
        activeDeliveryController = previousDeliveryController
      }

      // The aborted reader releases the stream and finishes an accepted delivery. Attaching it again has no effect.
      attachUpdates()

      if (!superseded) {
        if (revalidating) actionLedger.settleThrough(visit.actionCheckpoint)
        publish(idleNavigation)
        actionLedger.scheduleRefresh()
        if (!revalidating) loadFallbackDocument(url, historyCommitted || action !== 'push')
      }
    }

    /** Apply streamed updates while this delivery is active. */
    function attachUpdates() {
      void delivery.updates.attach(
        store,
        deliveryIdOf(storeAction),
        (update) => deliverChanges(store, update),
        recoverFailedDelivery,
      )
    }

    /**
     * Ignore failures from retired deliveries. If the active delivery fails, the store misses the server's later
     * changes and views may wait for frames that will never arrive, so reload the page unless a navigation that
     * replaces it is already loading or an earlier failure already reloaded it.
     */
    function recoverFailedDelivery(error: unknown) {
      if (visitController.signal.aborted) return

      reportError(error)
      if ((pending && pending.action !== 'revalidate') || !history.claimReload()) return

      cancelPending()
      reloadDocument()
    }
  }

  /**
   * Fall back to a full page load only if we're still trying to visit this URL. A failed refresh keeps the current
   * page unless the server redirected or denied it.
   */
  function recoverFailedLoad(visit: Visit, startingHref?: string, error?: unknown) {
    if (pending !== visit) return

    // A refresh that failed for an address the page has left could still succeed for the new one.
    const moved = startingHref !== undefined && location.href !== startingHref
    if (visit.action === 'revalidate' && !moved) actionLedger.settleThrough(visit.actionCheckpoint)

    cancelPending(visit)
    if (moved) return

    if (visit.action !== 'revalidate') {
      const url = error instanceof DocumentRequired ? (error.url ?? visit.url) : visit.url
      loadFallbackDocument(url, visit.action !== 'push')
    } else if (error instanceof DocumentRequired) {
      // The refresh URL keeps the hash, so replacing the location with it would only scroll to the fragment.
      reloadDocument()
    }
  }

  /**
   * Fetch the destination while the old page stays visible. Check the address again before committing the
   * result.
   */
  async function navigateTo(
    url: URL,
    action: Visit['action'],
    options: { target?: HistoryEntry; scroll?: boolean | undefined } = {},
  ) {
    const startingHref = location.href
    const visit = beginVisit(url, action, options.target)

    try {
      const revalidating = action === 'revalidate'
      const destination = await fetchDestination(
        url,
        visit.abortController.signal,
        revalidating,
        revalidating ? shownComponents() : undefined,
      )

      if (location.href === startingHref) commitDestination(visit, destination, options.scroll)
      else cancelPending(visit)
    } catch (error) {
      recoverFailedLoad(visit, startingHref, error)
    }
  }

  const controller: NavigationController = {
    subscribe(listener) {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },

    getSnapshot: () => state,

    currentVisit: () => committedVisit,

    async revalidate() {
      // The page asking to refresh may still be on screen while a new destination loads.
      if (pending && pending.action !== 'revalidate') return

      await navigateTo(new URL(location.href), 'revalidate')
    },

    revalidateAfterAction: actionLedger.recordAnswer,

    navigate(href, replace, scroll) {
      const url = new URL(href, location.href)

      if (usesNativeNavigation(url, history.current.url)) {
        history.rememberScroll()
        cancelPending()
        openDocument(url, replace)
        return
      }

      void navigateTo(url, replace ? 'replace' : 'push', { scroll })
    },

    submit(event, replace, scroll) {
      const href = getFormNavigation(event)
      if (!href) return

      event.preventDefault()
      controller.navigate(href, replace, scroll)
    },

    /** Intercept an eligible Link click only after the app's click handler has run. */
    follow(event, replace, scroll) {
      const destination = linkNavigation(event, history.current.url)
      if (!destination) return

      const { url, native } = destination
      if (native) {
        history.rememberScroll()
        cancelPending()

        // A document the link loads reads every answered change.
        if (loadsDocument(url)) actionLedger.settleAll()
        return
      }

      event.preventDefault()
      void navigateTo(url, replace ? 'replace' : 'push', { scroll })
    },
  }

  /** Start the visit before the browser moves. Even a failed load waits for that entry before recovering. */
  function interceptTraversal(target: HistoryEntry) {
    const visit = beginVisit(target.url, 'traverse', target)
    let prepared: Destination | undefined
    let loadError: unknown

    return {
      visitSignal: visit.abortController.signal,
      async prepare() {
        try {
          prepared = await fetchDestination(visit.url, visit.abortController.signal)
        } catch (error) {
          if (visit.abortController.signal.aborted) throw error
          loadError = error
        }
      },
      commit() {
        if (prepared) commitDestination(visit, prepared)
        else recoverFailedLoad(visit, undefined, loadError)
      },
      cancel: () => cancelPending(visit),
    }
  }

  /** Listen for Back, Forward, and page exit while the document is mounted. */
  function mount() {
    const mounted = new AbortController()
    const { signal } = mounted
    history.mount(signal, {
      intercept: interceptTraversal,
      fragment: cancelPending,
      traverse(target) {
        if (target) void navigateTo(target.url, 'traverse', { target })
        else {
          cancelPending()
          reloadDocument()
        }
      },
    })

    /** Stop both the pending fetch and the current page's stream when the user leaves the document. */
    function leave() {
      // The next document reads every answered change, so nothing waits for a refresh of this one.
      fragmentWait?.abort()
      actionLedger.settleAll()
      cancelPending()
      activeDeliveryController.abort()
    }

    /**
     * Leaving ended the page's delivery, even if the browser kept the page to show again on Back or Forward. Refresh a
     * restored page, so it has a live delivery that can stream and load components again.
     */
    function restore(event: PageTransitionEvent) {
      if (event.persisted) void navigateTo(new URL(location.href), 'revalidate')
    }

    window.addEventListener('pagehide', leave, { signal })
    window.addEventListener('pageshow', restore, { signal })

    return () => {
      mounted.abort()
      leave()
    }
  }

  return { controller, mount }
}
