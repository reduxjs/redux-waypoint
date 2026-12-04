import type { NavigationAction } from '@reduxjs/waypoint/internal/navigation'

export interface HistoryEntry {
  key: string
  url: URL
}

type ScrollPosition = { left: number; top: number }

const topOfPage: ScrollPosition = { left: 0, top: 0 }

/** The Waypoint key stored on the browser's current history entry, if it has one. */
function browserEntryKey(): string | undefined {
  const key: unknown = history.state?.waypointEntry

  return typeof key === 'string' ? key : undefined
}

function newKey() {
  // randomUUID is unavailable on some HTTP origins. Keys only need to be unique in this document.
  return crypto.getRandomValues(new Uint32Array(4)).join('-')
}

/** The Navigation API can hold a same-document traversal at its old entry until the destination is ready. */
function canInterceptTraversal(event: NavigateEvent) {
  return (
    event.navigationType === 'traverse' &&
    !event.hashChange &&
    event.canIntercept &&
    event.cancelable &&
    event.destination.sameDocument &&
    'NavigationPrecommitController' in window
  )
}

/**
 * The key identifies a visit, even when several entries have the same URL. Keep
 * scroll positions local to this document and preserve history state owned by others.
 */
export function navigationHistory() {
  const scrollPositions = new Map<string, ScrollPosition>()
  /** Navigation API entry keys, mapped to the Waypoint keys of the same entries. */
  const keysByNativeEntry = new Map<string, string>()

  let current = trackEntry(browserEntryKey() ?? newKey(), new URL(location.href))

  function tagBrowserEntry(key: string, url: URL) {
    history.replaceState({ ...history.state, waypointEntry: key }, '', url)
  }

  function trackEntry(key: string, url: URL): HistoryEntry {
    const nativeEntry = window.navigation?.currentEntry

    if (nativeEntry) keysByNativeEntry.set(nativeEntry.key, key)

    return { key, url }
  }

  function rememberScroll() {
    scrollPositions.set(current.key, { left: scrollX, top: scrollY })
  }

  function recordScroll() {
    if (location.href === current.url.href) rememberScroll()
  }

  /** A fragment change moves to another entry of this page. Key it and restore its last scroll position. */
  function recordFragment() {
    const url = new URL(location.href)
    const samePage = url.pathname === current.url.pathname && url.search === current.url.search

    if (url.href === current.url.href || !samePage) return

    const nativeKey = window.navigation?.currentEntry?.key
    const key = (nativeKey && keysByNativeEntry.get(nativeKey)) || browserEntryKey() || newKey()

    // A fragment entry never shares its key with the entry it came from.
    current = trackEntry(key === current.key ? newKey() : key, url)
    tagBrowserEntry(current.key, current.url)

    const saved = scrollPositions.get(current.key)
    if (saved) window.scrollTo({ ...saved, behavior: 'instant' })
  }

  return {
    get current() {
      return current
    },

    mount(signal: AbortSignal) {
      tagBrowserEntry(current.key, current.url)

      // Waypoint restores scroll positions itself until it unmounts.
      const previousRestoration = history.scrollRestoration
      history.scrollRestoration = 'manual'

      function releaseScrollRestoration() {
        history.scrollRestoration = previousRestoration
      }

      window.addEventListener('scroll', recordScroll, { passive: true, signal })
      window.addEventListener('hashchange', recordFragment, { signal })
      signal.addEventListener('abort', releaseScrollRestoration, { once: true })
    },

    rememberScroll,

    traversedEntry(): HistoryEntry | undefined {
      const key = browserEntryKey()

      if (key) return { key, url: new URL(location.href) }
    },

    interceptableTraversal(event: NavigateEvent): HistoryEntry | undefined {
      if (!canInterceptTraversal(event)) return

      const { destination } = event
      const key = keysByNativeEntry.get(destination.key)

      if (key && destination.url) return { key, url: new URL(destination.url) }
    },

    commit(url: URL, action: NavigationAction, target?: HistoryEntry) {
      // A traversal returns to its target's key, a replacement keeps the current key and a push starts a new one.
      const key = target?.key ?? (action === 'replace' ? (browserEntryKey() ?? current.key) : newKey())

      if (action === 'push') {
        history.pushState({ waypointEntry: key }, '', url)
      } else if (action === 'replace' || location.href !== url.href) {
        tagBrowserEntry(key, url)
      }

      current = trackEntry(key, url)
    },

    scroll(action: NavigationAction) {
      const restored = action === 'traverse' ? scrollPositions.get(current.key) : undefined

      window.scrollTo({ ...(restored ?? topOfPage), behavior: 'instant' })
    },
  }
}
