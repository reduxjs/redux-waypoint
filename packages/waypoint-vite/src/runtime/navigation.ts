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

function address(url: URL) {
  return url.pathname + url.search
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
  let pending: AbortController | undefined
  let active = initial

  function publish(next: NavigationState) {
    state = next
    for (const notify of listeners) notify()
  }

  function cancelPending() {
    if (!pending) return

    pending.abort()
    pending = undefined

    publish(idleNavigation)
  }

  function begin(url: URL, action: NavigationAction) {
    pending?.abort()

    const request = new AbortController()
    pending = request
    publish({ state: 'loading', destination: address(url) + url.hash, action })

    return request
  }

  function commit(
    request: AbortController,
    { url, model, updates }: Destination,
    action: NavigationAction,
    target?: HistoryEntry,
  ) {
    if (pending !== request || request.signal.aborted) return

    history.remember()
    const previous = active
    const delivery = startDelivery(model.route, model.changes)

    let fallback: 'assign' | 'replace' | undefined
    try {
      flushSync(() => {
        history.commit(url, action, target)
        active = request
        pending = undefined
        store.dispatch(delivery)

        if (store.getState().waypoint.delivery?.id !== delivery.meta) {
          throw new Error('The application store did not accept the destination.')
        }

        // Middleware can begin another visit while accepting this commit.
        if (!pending) publish(idleNavigation)
        show(model.root)
      })

      history.scroll(action)
    } catch {
      // If history already moved, the fallback must reuse that entry. A newer visit owns its own fallback.
      if (!request.signal.aborted && (!pending || pending === request)) {
        fallback = active === request || action !== 'push' ? 'replace' : 'assign'
      }
      request.abort()
      if (pending === request) pending = undefined
    }

    if (active === request) previous.abort()
    // Even a middleware exception after reduction can leave an accepted delivery to finish.
    void receiveStateUpdates(store, updates, delivery.meta, request.signal).catch((error: unknown) => {
      if (!request.signal.aborted) reportError(error)
    })

    if (fallback) {
      publish(idleNavigation)
      location[fallback](url)
    }
  }

  async function visit(url: URL, action: NavigationAction, target?: HistoryEntry) {
    const start = location.href
    const request = begin(url, action)

    try {
      const destination = await fetchDestination(url, request.signal)

      if (location.href !== start) {
        if (pending === request) cancelPending()
        return
      }

      commit(request, destination, action, target)
    } catch {
      if (pending !== request) return
      cancelPending()
      if (location.href !== start) return

      if (action === 'push') location.assign(url)
      else location.replace(url)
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

        if (replace) location.replace(url)
        else location.assign(url)

        return
      }
      void visit(url, replace ? 'replace' : 'push')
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

      void visit(url, replace ? 'replace' : 'push')
    },
  }

  function mount() {
    const restore = history.mount()
    let intercepted: HistoryEntry | undefined

    function popstate() {
      const target = history.traversal()
      const url = new URL(location.href)

      if (intercepted || (url.href === history.current.url.href && target?.key === history.current.key)) return

      if (address(url) === address(history.current.url) && url.hash !== history.current.url.hash) {
        // hashchange runs after the browser has scrolled to its fragment.
        cancelPending()
      } else if (target) {
        void visit(url, 'traverse', target)
      } else {
        cancelPending()
        location.reload()
      }
    }

    // Cancellable traversals can keep the old address and content together until Flight
    // is ready. Other browsers notify us in popstate after they have moved the address.
    function beforeTraversal(event: NavigateEvent) {
      if (
        event.navigationType !== 'traverse' ||
        event.hashChange ||
        !event.canIntercept ||
        !event.cancelable ||
        !event.destination.sameDocument ||
        !('NavigationPrecommitController' in window)
      )
        return
      const target = history.beforeTraversal(event.destination)
      if (!target) return

      const request = begin(target.url, 'traverse')
      let prepared: Destination | undefined

      const abort = () => {
        if (intercepted === target) intercepted = undefined
        if (pending === request) cancelPending()
      }

      event.signal.addEventListener('abort', abort, { once: true })

      event.intercept({
        scroll: 'manual',
        focusReset: 'manual',
        async precommitHandler() {
          try {
            prepared = await fetchDestination(target.url, request.signal)
            request.signal.throwIfAborted()
          } catch (error) {
            if (request.signal.aborted) throw error
            // Let the browser enter the requested entry first, then load its document.
          }
          intercepted = target
        },
        async handler() {
          intercepted = undefined
          event.signal.removeEventListener('abort', abort)
          if (pending !== request || request.signal.aborted) return

          if (prepared) {
            commit(request, prepared, 'traverse', target)
            return
          }

          cancelPending()
          location.replace(target.url)
        },
      })
    }

    function leave() {
      cancelPending()
      active.abort()
    }

    window.navigation?.addEventListener('navigate', beforeTraversal)

    window.addEventListener('popstate', popstate)
    window.addEventListener('scroll', history.recordScroll, { passive: true })
    window.addEventListener('hashchange', history.fragment)
    window.addEventListener('pagehide', leave)

    return () => {
      window.navigation?.removeEventListener('navigate', beforeTraversal)

      window.removeEventListener('popstate', popstate)
      window.removeEventListener('scroll', history.recordScroll)
      window.removeEventListener('hashchange', history.fragment)
      window.removeEventListener('pagehide', leave)

      restore()
      leave()
    }
  }

  return { controller, mount }
}
