import type { NavigationAction, NavigationController, NavigationState } from '@reduxjs/waypoint/internal/navigation'
import type { ReactNode } from 'react'

import type { DocumentStore, FlightDestination, FlightNavigation } from './model'
import type { HistoryEntry } from './navigation-history'

import { commitNavigation, receiveStateUpdates } from '@reduxjs/waypoint/internal/hydration'
import { idleNavigation } from '@reduxjs/waypoint/internal/navigation'
import { createFromReadableStream } from '@vitejs/plugin-rsc/browser'
import { flushSync } from 'react-dom'

import { flightType } from './model'
import { navigationHistory } from './navigation-history'

interface Destination {
  url: URL
  model: FlightDestination
  updates: FlightNavigation['updates']
}

function address(url: URL) {
  return url.pathname + url.search
}

async function loadDestination(url: URL, signal: AbortSignal): Promise<Destination> {
  const response = await fetch(url, {
    headers: { Accept: flightType },
    signal,
    mode: 'same-origin',
    cache: 'no-store',
  })
  const final = response.redirected ? new URL(response.url) : url
  if (!response.ok || response.headers.get('Content-Type')?.split(';')[0] !== flightType || !response.body) {
    throw new Error('Expected a Waypoint navigation response.')
  }

  const { content, updates } = await createFromReadableStream<FlightNavigation>(response.body)
  if (!content?.getReader || !updates?.[Symbol.asyncIterator]) throw new Error('Unexpected Waypoint streams.')
  const model = await createFromReadableStream<FlightDestination>(content)
  if (
    model.route?.pathname !== final.pathname ||
    typeof model.route.pattern !== 'string' ||
    !model.root ||
    !model.changes ||
    !Array.isArray(model.modules)
  ) {
    throw new Error('Unexpected Waypoint destination.')
  }
  return { url: final, model, updates }
}

/** Pending requests own no visible content. The committed stream stays live until
 * its replacement commits, including while the browser prepares a history traversal.
 */
export function createNavigationController(store: DocumentStore, show: (root: ReactNode) => void) {
  const history = navigationHistory()
  const listeners = new Set<() => void>()
  let state = idleNavigation
  let pending: AbortController | undefined
  let active: AbortController | undefined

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
    active = request
    pending = undefined

    flushSync(() => {
      history.commit(url, action, target)
      store.dispatch(commitNavigation({ route: model.route, changes: model.changes }))
      const route = store.getState().waypoint
      if (route.pathname !== model.route.pathname || route.pattern !== model.route.pattern) {
        throw new Error('The application store did not accept the destination.')
      }
      publish(idleNavigation)
      show(model.root)
    })
    const route = store.getState().waypoint
    previous?.abort()
    history.scroll(action)
    void receiveStateUpdates(store, updates, { route, signal: request.signal }).catch((error: unknown) => {
      if (!request.signal.aborted) reportError(error)
    })
  }

  async function visit(url: URL, action: NavigationAction, target?: HistoryEntry) {
    const start = location.href
    const request = begin(url, action)
    try {
      const destination = await loadDestination(url, request.signal)
      if (location.href !== start) {
        if (pending === request) cancelPending()
        return
      }
      commit(request, destination, action, target)
    } catch {
      if (request.signal.aborted) return
      const stillHere = location.href === start || active === request
      cancelPending()
      if (!stillHere) return
      // Traversal already selected its entry. A fallback document should occupy that entry.
      if (action === 'push' && active !== request) location.assign(url)
      else location.replace(url)
    }
  }

  function native(url: URL) {
    return url.origin !== location.origin || !/^https?:$/.test(url.protocol) || !!(url.username || url.password)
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
      if (native(url) || href.includes('#')) {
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
        href.includes('#') ||
        native(url) ||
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
            prepared = await loadDestination(target.url, request.signal)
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
            try {
              commit(request, prepared, 'traverse', target)
              return
            } catch {
              // A rejected store commit also requires a fresh document in this entry.
            }
          }
          cancelPending()
          location.replace(target.url)
        },
      })
    }

    function leave() {
      cancelPending()
      active?.abort()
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
