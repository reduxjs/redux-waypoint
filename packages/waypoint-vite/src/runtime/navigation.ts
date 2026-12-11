import type { NavigationAction, NavigationController, NavigationState } from '@reduxjs/waypoint/internal/navigation'
import type { MouseEvent, ReactNode } from 'react'

import type { Destination } from './fetch-destination'
import type { DocumentStore } from './model'
import type { HistoryEntry } from './navigation-history'

import { deliverChanges, refreshDelivery, startDelivery } from '@reduxjs/waypoint/internal/hydration'
import { idleNavigation } from '@reduxjs/waypoint/internal/navigation'
import { flushSync } from 'react-dom'

import { fetchDestination } from './fetch-destination'
import { DocumentRequired } from './model'
import { navigationHistory } from './navigation-history'
import { presentPage } from './navigation-presentation'

interface Visit {
  url: URL
  action: NavigationAction | 'revalidate'
  /** The existing history entry for a Back or Forward visit. */
  target: HistoryEntry | undefined
  /** Abort the pending Flight fetch and stop reading its updates, including after the visit commits. */
  request: AbortController
  /**
   * How many action answers that refresh the page had arrived when the visit started. The server rendered it after
   * each of their changes.
   */
  answeredBefore: number
}

/** An action's answer that waits until the page shows its change. */
type AwaitedAnswer = { answer: number; resolve: () => void }

function pathAndSearch(url: URL) {
  return url.pathname + url.search
}

function isFragmentOf(url: URL, href: string) {
  return url.href.includes('#') && url.href.split('#', 1)[0] === href.split('#', 1)[0]
}

/** Other schemes and fragments of the current address keep this document. */
function loadsDocument(url: URL) {
  return /^https?:$/.test(url.protocol) && !isFragmentOf(url, location.href)
}

/** During a fallback traversal the address bar can move before Flight replaces the visible page. */
function usesNativeNavigation(url: URL, visible: URL) {
  return (
    url.origin !== location.origin ||
    !/^https?:$/.test(url.protocol) ||
    !!(url.username || url.password) ||
    (isFragmentOf(url, location.href) && isFragmentOf(url, visible.href))
  )
}

/** Let the browser handle shortcuts such as Ctrl-click to open a new tab. */
function isPlainPrimaryClick(event: MouseEvent<HTMLAnchorElement>) {
  return event.cancelable && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

/**
 * Use native navigation for anchor attributes the Flight fetch wouldn't honor, including referrer policy and
 * link auditing.
 */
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
  show: (
    root: ReactNode,
    readComponent: Destination['readComponent'],
    revalidating: boolean,
    updates: Destination['updates'],
    signal: AbortSignal,
  ) => void,
  initialDelivery: AbortController,
  shownComponents: () => string | undefined = () => undefined,
) {
  const history = navigationHistory()
  const listeners = new Set<() => void>()

  let state = idleNavigation
  let pending: Visit | undefined
  let activeDelivery = initialDelivery
  let fragmentWait: AbortController | undefined

  // The document's first page has no Visit. Each navigation that commits replaces it, and a refresh keeps it.
  let committedVisit: object = {}

  // Answers that refresh the page, and the ones the page doesn't show yet. That's every action's redirect or success,
  // except a success whose action declines the refresh, if its status arrives while its page shows and nothing loads,
  // and its body arrives too.
  let answeredActions = 0
  let awaitingRefresh: AwaitedAnswer[] = []

  function publish(next: NavigationState) {
    state = next
    for (const notify of listeners) notify()
  }

  /** Cancel the previous pending fetch as soon as a newer visit starts. The current page stays visible. */
  function beginVisit(url: URL, action: Visit['action'], target?: HistoryEntry): Visit {
    fragmentWait?.abort()
    pending?.request.abort()

    const visit = { url, action, target, request: new AbortController(), answeredBefore: answeredActions }
    pending = visit
    publish({ state: 'loading', destination: pathAndSearch(url) + url.hash, action })

    return visit
  }

  /** Only the current pending visit can return navigation to idle. The page that stays may still owe a refresh. */
  function cancelPending(visit = pending) {
    if (!visit || visit !== pending) return

    visit.request.abort()
    pending = undefined
    publish(idleNavigation)
    refreshForActionsLater()
  }

  /**
   * Hand a URL to the browser. A new document reads every answered change, so the page it replaces owes no refresh. A
   * URL that keeps this document, such as a fragment of this page, still leaves the page to refresh if an answer waits.
   */
  function openDocument(url: URL, replace: boolean) {
    if (loadsDocument(url)) settleActions(answeredActions)

    if (replace) location.replace(url)
    else location.assign(url)
  }

  /** Load this page's document again, which reads every answered change. */
  function reloadDocument() {
    settleActions(answeredActions)
    location.reload()
  }

  /**
   * Resolve the action calls that wait for answers up to `through`, once a committed page shows their changes. A refresh
   * that fails also resolves the calls it would have answered, so a failure doesn't start another refresh.
   */
  function settleActions(through: number) {
    awaitingRefresh = awaitingRefresh.filter(({ answer, resolve }) => {
      if (answer > through) return true

      resolve()
      return false
    })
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
   * Refresh the page if it doesn't show an answered action's change and nothing is loading. An answer never restarts a
   * loading visit. The visit checks again when it ends, so the answers that arrive meanwhile share one refresh. The check
   * waits for the next task, so it reads the address after the browser follows a link to a fragment.
   */
  function refreshForActionsLater() {
    if (awaitingRefresh.length === 0) return

    setTimeout(() => {
      if (!pending && awaitingRefresh.length > 0) void navigateTo(new URL(location.href), 'revalidate')
    })
  }

  /**
   * Update the URL, Redux state, and React tree together so the new page sees its own route. The destination's shell
   * is ready, so this render shows it without hiding the page. If the commit fails, load the document unless a newer
   * visit has already started.
   */
  function commitDestination(
    visit: Visit,
    { url, model, updates, readComponent, refreshCheckpoint }: Destination,
    scroll?: boolean,
  ) {
    const { action, target, request } = visit
    if (pending !== visit || request.signal.aborted) return

    const revalidating = action === 'revalidate'
    let delivery: ReturnType<typeof startDelivery | typeof refreshDelivery>
    if (revalidating) {
      const current = store.getState().waypoint
      if (
        !refreshCheckpoint ||
        current.pathname !== model.route.pathname ||
        current.pattern !== model.route.pattern ||
        url.href !== visit.url.href
      ) {
        settleActions(visit.answeredBefore)
        cancelPending(visit)
        return
      }
      delivery = refreshDelivery(refreshCheckpoint.changes, refreshCheckpoint.state)
    } else {
      history.rememberScroll()
      delivery = startDelivery(model.route, model.changes)
    }

    const previousDelivery = activeDelivery
    const previousUrl = history.current.url
    const previousFocus = document.activeElement

    try {
      flushSync(() => {
        if (!revalidating) {
          history.commit(url, action, target)
          committedVisit = visit
        }
        activeDelivery = request
        pending = undefined

        // Query results apply before this check so the delivery sends one store notification. If the store rejects
        // the delivery, a navigation falls back to a document load. A refresh keeps the current page, and the query
        // results it applied stay cached without retention.
        deliverChanges(store, delivery)
        if (store.getState().waypoint.delivery?.id !== delivery.meta) {
          throw new Error('The application store did not accept the destination.')
        }

        // Updates that arrived before the commit belong in its first render.
        attachUpdates()

        // Middleware can start a new visit during dispatch. Keep its loading state.
        if (!pending) publish(idleNavigation)
        show(model.root, readComponent, revalidating, updates, request.signal)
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

    previousDelivery.abort()

    // The server rendered this page after every answer up to its stamp. A later answer waits for the next check, or for
    // a visit that middleware started during dispatch.
    settleActions(visit.answeredBefore)
    refreshForActionsLater()

    /** If the commit failed partway through, cancel its stream before falling back to a full page load. */
    function recoverFailedCommit() {
      // If this visit became active, we already updated history. A fallback page load must reuse that entry.
      const historyMoved = !revalidating && activeDelivery === request
      const superseded = request.signal.aborted || (pending !== undefined && pending !== visit)

      request.abort()
      if (pending === visit) pending = undefined
      if (historyMoved || store.getState().waypoint.delivery?.id === delivery.meta) previousDelivery.abort()
      else if (revalidating) activeDelivery = previousDelivery

      // Middleware may have forwarded the Redux action before throwing. The aborted reader releases the stream and
      // finishes that delivery if the store accepted it. If the commit already attached the reader, this adds nothing.
      attachUpdates()

      if (!superseded) {
        if (revalidating) settleActions(visit.answeredBefore)
        publish(idleNavigation)
        refreshForActionsLater()
        if (!revalidating) loadFallbackDocument(url, historyMoved || action !== 'push')
      }
    }

    /** Apply this visit's updates while its request is live. */
    function attachUpdates() {
      void updates.attach(store, delivery.meta, (update) => deliverChanges(store, update), recoverFailedDelivery)
    }

    /**
     * Ignore a failure reported after the request ends. If the live delivery fails, the store misses the server's later
     * changes and views may wait for frames that will never arrive, so reload the page unless a navigation that
     * replaces it is already loading or an earlier failure already reloaded it.
     */
    function recoverFailedDelivery(error: unknown) {
      if (request.signal.aborted) return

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
    if (visit.action === 'revalidate' && !moved) settleActions(visit.answeredBefore)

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
        visit.request.signal,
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

    revalidateAfterAction() {
      const answer = ++answeredActions
      const refreshed = new Promise<void>((resolve) => awaitingRefresh.push({ answer, resolve }))
      refreshForActionsLater()

      return refreshed
    },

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

    /** Intercept an eligible Link click only after the app's click handler has run. */
    follow(event, replace, scroll) {
      if (!isPlainPrimaryClick(event)) return

      const link = event.currentTarget
      const target = link.getAttribute('target') ?? document.querySelector('base[target]')?.getAttribute('target')

      // A download or a link targeting another window leaves the current page open.
      if (link.hasAttribute('download') || (target && target.toLowerCase() !== '_self')) return

      const url = new URL(link.href)

      // The browser handles explicit targets and links that rely on native anchor behavior.
      if (target != null || usesNativeNavigation(url, history.current.url) || hasNativeLinkBehavior(link)) {
        history.rememberScroll()
        cancelPending()

        // A document the link loads reads every answered change.
        if (loadsDocument(url)) settleActions(answeredActions)
        return
      }

      event.preventDefault()
      void navigateTo(url, replace ? 'replace' : 'push', { scroll })
    },
  }

  /** Listen for Back, Forward, and page exit while the document is mounted. */
  function mount() {
    const mounted = new AbortController()
    const { signal } = mounted
    history.mount(signal)

    // Remember which entry the Navigation API will commit so popstate doesn't start a second visit.
    let intercepted: HistoryEntry | undefined

    /** Without an intercepted traversal, popstate fires after the browser has already changed the URL. */
    function popstate() {
      const target = history.traversedEntry()
      const url = new URL(location.href)
      const { current } = history

      const alreadyCurrent = url.href === current.url.href && target?.key === current.key
      if (intercepted || alreadyCurrent) return

      const fragmentOnly = pathAndSearch(url) === pathAndSearch(current.url) && url.href !== current.url.href

      if (fragmentOnly) {
        // hashchange runs after the browser has scrolled to its fragment.
        cancelPending()
      } else if (target) {
        void navigateTo(url, 'traverse', { target })
      } else {
        cancelPending()
        reloadDocument()
      }
    }

    /**
     * When the browser supports delaying Back or Forward, fetch Flight before the URL changes. Otherwise handle
     * the new address in popstate.
     */
    function beforeTraversal(event: NavigateEvent) {
      const target = history.interceptableTraversal(event)
      if (!target) return

      const visit = beginVisit(target.url, 'traverse', target)
      let prepared: Destination | undefined
      let loadError: unknown

      const abort = () => {
        if (intercepted === target) intercepted = undefined
        cancelPending(visit)
      }

      event.signal.addEventListener('abort', abort, { once: true })

      event.intercept({
        scroll: 'manual',
        focusReset: 'manual',
        /** Prepare the destination while the browser still shows the previous entry. */
        async precommitHandler() {
          try {
            prepared = await fetchDestination(visit.url, visit.request.signal)
            visit.request.signal.throwIfAborted()
          } catch (error) {
            if (visit.request.signal.aborted) throw error
            // Let the browser enter the requested entry first, then handle the failed load.
            loadError = error
          }
          intercepted = target
        },
        /** Once the URL changes, show the prepared page or load the document if the fetch failed. */
        async handler() {
          intercepted = undefined
          event.signal.removeEventListener('abort', abort)
          if (prepared) commitDestination(visit, prepared)
          else recoverFailedLoad(visit, undefined, loadError)
        },
      })
    }

    /** Stop both the pending fetch and the current page's stream when the user leaves the document. */
    function leave() {
      // The next document reads every answered change, so nothing waits for a refresh of this one.
      fragmentWait?.abort()
      settleActions(answeredActions)
      cancelPending()
      activeDelivery.abort()
    }

    /**
     * Leaving ended the page's delivery, even if the browser kept the page to show again on Back or Forward. Refresh a
     * restored page, so it has a live delivery that can stream and load components again.
     */
    function restore(event: PageTransitionEvent) {
      if (event.persisted) void navigateTo(new URL(location.href), 'revalidate')
    }

    window.navigation?.addEventListener('navigate', beforeTraversal, { signal })
    window.addEventListener('popstate', popstate, { signal })
    window.addEventListener('pagehide', leave, { signal })
    window.addEventListener('pageshow', restore, { signal })

    return () => {
      mounted.abort()
      leave()
    }
  }

  return { controller, mount }
}
