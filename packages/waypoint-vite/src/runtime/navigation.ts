import type { NavigationAction, NavigationController, NavigationState } from '@reduxjs/waypoint/internal/navigation'
import type { ReactNode } from 'react'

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
  target: HistoryEntry | undefined
  request: AbortController
}

function address(url: URL) {
  return url.pathname + url.search
}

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

/** Pending requests own no visible content. The committed stream stays live until
 * its replacement commits, including while the browser prepares a history traversal.
 */
export function createNavigationController(
  store: DocumentStore,
  show: (root: ReactNode) => void,
  initial: AbortController,
) {
  const history = navigationHistory()
  const listeners = new Set<() => void>()
  let state = idleNavigation
  let pending: Visit | undefined
  let activeDelivery = initial

  function publish(next: NavigationState) {
    state = next
    for (const notify of listeners) notify()
  }

  function cancelPending(visit = pending) {
    if (!visit || visit !== pending) return

    visit.request.abort()
    pending = undefined
    publish(idleNavigation)
  }

  function begin(url: URL, action: NavigationAction, target?: HistoryEntry): Visit {
    pending?.request.abort()

    const visit = { url, action, target, request: new AbortController() }
    pending = visit
    publish({ state: 'loading', destination: address(url) + url.hash, action })
    return visit
  }

  function commitDestination(visit: Visit, { url, model, updates }: Destination) {
    const { action, target, request } = visit
    if (pending !== visit || request.signal.aborted) return

    history.remember()
    const previous = activeDelivery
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

    previous.abort()
    receiveUpdates()

    function recoverFailedCommit() {
      const historyMoved = activeDelivery === request
      const superseded = request.signal.aborted || (pending !== undefined && pending !== visit)

      request.abort()
      if (pending === visit) pending = undefined
      if (historyMoved) previous.abort()

      // Middleware may have forwarded the Redux action before throwing. The aborted
      // reader releases the stream and finishes that delivery if the store accepted it.
      receiveUpdates()
      if (!superseded) {
        publish(idleNavigation)
        openDocument(url, historyMoved || action !== 'push')
      }
    }

    function receiveUpdates() {
      void receiveStateUpdates(store, updates, delivery.meta, request.signal).catch((error: unknown) => {
        if (!request.signal.aborted) reportError(error)
      })
    }
  }

  function failedToLoad(visit: Visit, startingAddress?: string) {
    if (pending !== visit) return

    cancelPending(visit)
    if (startingAddress === undefined || location.href === startingAddress) {
      openDocument(visit.url, visit.action !== 'push')
    }
  }

  async function navigateTo(url: URL, action: NavigationAction, target?: HistoryEntry) {
    const start = location.href
    const visit = begin(url, action, target)

    try {
      const destination = await fetchDestination(url, visit.request.signal)
      if (location.href === start) commitDestination(visit, destination)
      else cancelPending(visit)
    } catch {
      failedToLoad(visit, start)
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

    navigate(href, replace) {
      const url = new URL(href, location.href)

      if (needsDocument(href, url)) {
        history.remember()
        cancelPending()

        openDocument(url, replace)

        return
      }
      void navigateTo(url, replace ? 'replace' : 'push')
    },

    follow(event, href, replace) {
      if (!event.cancelable || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return

      const link = event.currentTarget
      const target = link.getAttribute('target') ?? document.querySelector('base[target]')?.getAttribute('target')

      if (link.hasAttribute('download') || (target && target.toLowerCase() !== '_self')) return

      const url = new URL(link.href)

      if (
        target != null ||
        needsDocument(href, url) ||
        ['ping', 'referrerpolicy', 'attributionsrc'].some((name) => link.hasAttribute(name)) ||
        link.relList.contains('external') ||
        link.relList.contains('noreferrer')
      ) {
        history.remember()
        cancelPending()
        return
      }

      event.preventDefault()

      void navigateTo(url, replace ? 'replace' : 'push')
    },
  }

  function mount() {
    const listeners = new AbortController()
    const { signal } = listeners
    history.mount(signal)
    let intercepted: HistoryEntry | undefined

    function popstate() {
      const target = history.traversal()
      const url = new URL(location.href)

      if (intercepted || (url.href === history.current.url.href && target?.key === history.current.key)) return

      if (address(url) === address(history.current.url) && url.hash !== history.current.url.hash) {
        // hashchange runs after the browser has scrolled to its fragment.
        cancelPending()
      } else if (target) {
        void navigateTo(url, 'traverse', target)
      } else {
        cancelPending()
        location.reload()
      }
    }

    // Cancellable traversals can keep the old address and content together until Flight
    // is ready. Other browsers notify us in popstate after they have moved the address.
    function beforeTraversal(event: NavigateEvent) {
      const target = history.interceptableTraversal(event)
      if (!target) return

      const visit = begin(target.url, 'traverse', target)
      let prepared: Destination | undefined

      const abort = () => {
        if (intercepted === target) intercepted = undefined
        cancelPending(visit)
      }

      event.signal.addEventListener('abort', abort, { once: true })

      event.intercept({
        scroll: 'manual',
        focusReset: 'manual',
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
        async handler() {
          intercepted = undefined
          event.signal.removeEventListener('abort', abort)
          if (prepared) commitDestination(visit, prepared)
          else failedToLoad(visit)
        },
      })
    }

    function leave() {
      cancelPending()
      activeDelivery.abort()
    }

    window.navigation?.addEventListener('navigate', beforeTraversal, { signal })
    window.addEventListener('popstate', popstate, { signal })
    window.addEventListener('pagehide', leave, { signal })

    return () => {
      listeners.abort()
      leave()
    }
  }

  return { controller, mount }
}
