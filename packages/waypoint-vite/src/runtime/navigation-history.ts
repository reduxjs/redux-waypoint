import type { NavigationAction } from '@reduxjs/waypoint/internal/navigation'

export interface HistoryEntry {
  key: string
  url: URL
}

type Point = { left: number; top: number }

function currentKey(): string | undefined {
  const key: unknown = history.state?.waypointEntry

  return typeof key === 'string' ? key : undefined
}

/** The key identifies a visit, even when several entries have the same URL. Keep
 * scroll positions local to this document and preserve history state owned by others.
 */
export function navigationHistory() {
  const positions = new Map<string, Point>()
  const nativeKeys = new Map<string, string>()

  function tag(key: string, url: URL) {
    history.replaceState({ ...history.state, waypointEntry: key }, '', url)
  }

  function entry(key: string, url: URL): HistoryEntry {
    const native = window.navigation?.currentEntry

    if (native) nativeKeys.set(native.key, key)

    return { key, url }
  }

  function newKey() {
    // randomUUID is unavailable on some HTTP origins. Keys only need to be unique in this document.
    return crypto.getRandomValues(new Uint32Array(4)).join('-')
  }

  function remember() {
    positions.set(current.key, { left: scrollX, top: scrollY })
  }

  function recordScroll() {
    if (location.href === current.url.href) remember()
  }

  function recordFragment() {
    const url = new URL(location.href)
    if (url.href === current.url.href || url.pathname !== current.url.pathname || url.search !== current.url.search)
      return

    const known = window.navigation?.currentEntry?.key
    const key = (known && nativeKeys.get(known)) || currentKey() || newKey()
    current = entry(key === current.key ? newKey() : key, url)

    tag(current.key, current.url)

    const point = positions.get(current.key)
    if (point) window.scrollTo({ ...point, behavior: 'instant' })
  }

  let current = entry(currentKey() ?? newKey(), new URL(location.href))

  return {
    get current() {
      return current
    },

    mount(signal: AbortSignal) {
      tag(current.key, current.url)

      const previous = history.scrollRestoration
      history.scrollRestoration = 'manual'
      window.addEventListener('scroll', recordScroll, { passive: true, signal })
      window.addEventListener('hashchange', recordFragment, { signal })
      signal.addEventListener(
        'abort',
        () => {
          history.scrollRestoration = previous
        },
        { once: true },
      )
    },

    remember,

    traversal(): HistoryEntry | undefined {
      const key = currentKey()

      if (key) return { key, url: new URL(location.href) }
    },

    interceptableTraversal(event: NavigateEvent): HistoryEntry | undefined {
      if (
        event.navigationType !== 'traverse' ||
        event.hashChange ||
        !event.canIntercept ||
        !event.cancelable ||
        !event.destination.sameDocument ||
        !('NavigationPrecommitController' in window)
      )
        return

      const { destination } = event
      const key = nativeKeys.get(destination.key)

      if (key && destination.url) return { key, url: new URL(destination.url) }
    },

    commit(url: URL, action: NavigationAction, target?: HistoryEntry) {
      const key = target?.key ?? (action === 'replace' ? (currentKey() ?? current.key) : newKey())

      if (action === 'push') history.pushState({ waypointEntry: key }, '', url)
      else if (action === 'replace' || location.href !== url.href) tag(key, url)

      current = entry(key, url)
    },

    scroll(action: NavigationAction) {
      const point = action === 'traverse' ? positions.get(current.key) : undefined

      window.scrollTo({ ...(point ?? { left: 0, top: 0 }), behavior: 'instant' })
    },
  }
}
