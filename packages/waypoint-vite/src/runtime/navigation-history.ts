import type { NavigationAction } from '@reduxjs/waypoint/internal/navigation'

export interface HistoryEntry {
  key: string
  url: URL
}

type ScrollPosition = { left: number; top: number }

const topOfPage: ScrollPosition = { left: 0, top: 0 }

/** Read the Waypoint key from the current history entry, if Waypoint has assigned one. */
function browserEntryKey(): string | undefined {
  const key: unknown = history.state?.waypointEntry

  return typeof key === 'string' ? key : undefined
}

function newKey() {
  // randomUUID is unavailable on some HTTP origins. Keys only need to be unique in this document.
  return crypto.getRandomValues(new Uint32Array(4)).join('-')
}

/** Back and Forward can wait for Flight if the browser supports a cancelable precommit handler. */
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
  /** Use the browser's entry key to find the Waypoint entry during Back and Forward navigation. */
  const keysByNativeEntry = new Map<string, string>()

  let current = trackEntry(browserEntryKey() ?? newKey(), new URL(location.href))

  /** Add our key to the current entry and preserve the rest of `history.state`. */
  function tagBrowserEntry(key: string, url: URL) {
    history.replaceState({ ...history.state, waypointEntry: key }, '', url)
  }

  /** Associate the browser's current entry with the key Waypoint uses for scroll restoration. */
  function trackEntry(key: string, url: URL): HistoryEntry {
    const nativeEntry = window.navigation?.currentEntry

    if (nativeEntry) keysByNativeEntry.set(nativeEntry.key, key)

    return { key, url }
  }

  function rememberScroll() {
    scrollPositions.set(current.key, { left: scrollX, top: scrollY })
  }

  /** A scroll event can arrive after the URL changes. Only save it for the page it came from. */
  function recordScroll() {
    if (location.href === current.url.href) rememberScroll()
  }

  /**
   * A fragment gets its own history entry. Restore its saved scroll position if the user has visited that entry
   * before.
   */
  function recordFragment() {
    const url = new URL(location.href)
    const samePage = url.pathname === current.url.pathname && url.search === current.url.search

    if (url.href === current.url.href || !samePage) return

    const nativeKey = window.navigation?.currentEntry?.key
    const key = (nativeKey && keysByNativeEntry.get(nativeKey)) || browserEntryKey() || newKey()

    // Browsers can copy history state when the fragment changes. Give the new entry its own key in that case.
    current = trackEntry(key === current.key ? newKey() : key, url)
    tagBrowserEntry(current.key, current.url)

    const saved = scrollPositions.get(current.key)
    if (saved) window.scrollTo({ ...saved, behavior: 'instant' })
  }

  return {
    get current() {
      return current
    },

    /** Track history and scroll events for as long as this document is mounted. */
    mount(signal: AbortSignal) {
      tagBrowserEntry(current.key, current.url)

      // Disable the browser's automatic restoration while Waypoint restores scroll positions.
      const previousRestoration = history.scrollRestoration
      history.scrollRestoration = 'manual'

      signal.addEventListener(
        'abort',
        () => {
          history.scrollRestoration = previousRestoration
        },
        { once: true },
      )

      window.addEventListener('scroll', recordScroll, { passive: true, signal })
      window.addEventListener('hashchange', recordFragment, { signal })
    },

    rememberScroll,

    /**
     * Mark the current entry before a recovery reload, or return false if an earlier recovery already marked it. The
     * browser keeps the mark in the entry's history state through the reload, so a failure that repeats on every load
     * reloads only once.
     */
    claimReload() {
      if (history.state?.waypointReloaded === true) return false

      history.replaceState({ ...history.state, waypointReloaded: true }, '')
      return true
    },

    /** Read the key after popstate fires so Back and Forward can reuse the entry the browser just selected. */
    traversedEntry(): HistoryEntry | undefined {
      const key = browserEntryKey()

      if (key) return { key, url: new URL(location.href) }
    },

    /** Find the destination entry while the browser can still delay the traversal. */
    interceptableTraversal(event: NavigateEvent): HistoryEntry | undefined {
      if (!canInterceptTraversal(event)) return

      const { destination } = event
      const key = keysByNativeEntry.get(destination.key)

      if (key && destination.url) return { key, url: new URL(destination.url) }
    },

    commit(url: URL, action: NavigationAction, target?: HistoryEntry) {
      // Back and Forward reuse the destination's key. Replace keeps the current key, and push gets a new one.
      const key = target?.key ?? (action === 'replace' ? (browserEntryKey() ?? current.key) : newKey())

      if (action === 'push') {
        history.pushState({ waypointEntry: key }, '', url)
      } else if (action === 'replace' || location.href !== url.href) {
        tagBrowserEntry(key, url)
      }

      current = trackEntry(key, url)
    },

    /** Return to the saved position on Back or Forward. Start new visits at the top. */
    scroll(action: NavigationAction) {
      const restored = action === 'traverse' ? scrollPositions.get(current.key) : undefined

      window.scrollTo({ ...(restored ?? topOfPage), behavior: 'instant' })
    },
  }
}
