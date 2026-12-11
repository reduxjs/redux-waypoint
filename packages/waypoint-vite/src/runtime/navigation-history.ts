import type { NavigationAction } from '@reduxjs/waypoint/internal/navigation'

export interface HistoryEntry {
  key: string
  url: URL
}

/** The controller owns the visit that the browser delays between a traversal's two phases. */
interface TraversalHandlers {
  intercept(target: HistoryEntry): {
    visitSignal: AbortSignal
    prepare(): Promise<void>
    commit(): void
    cancel(): void
  }
  traverse(target: HistoryEntry | undefined): void
  fragment(): void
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

  function isFragmentChange(url: URL) {
    return url.href !== current.url.href && url.pathname === current.url.pathname && url.search === current.url.search
  }

  /**
   * A fragment gets its own history entry. Restore its saved scroll position if the user has visited that entry
   * before.
   */
  function recordFragment() {
    const url = new URL(location.href)
    if (!isFragmentChange(url)) return

    const nativeKey = window.navigation?.currentEntry?.key
    const key = (nativeKey && keysByNativeEntry.get(nativeKey)) || browserEntryKey() || newKey()

    // Browsers can copy history state when the fragment changes. Give the new entry its own key in that case.
    current = trackEntry(key === current.key ? newKey() : key, url)
    tagBrowserEntry(current.key, current.url)

    const saved = scrollPositions.get(current.key)
    if (saved) window.scrollTo({ ...saved, behavior: 'instant' })
  }

  function listenForTraversals(mountSignal: AbortSignal, handlers: TraversalHandlers) {
    // Between precommit and commit, popstate can announce the entry the Navigation API is about to show.
    let intercepted: HistoryEntry | undefined

    function beforeTraversal(event: NavigateEvent) {
      if (!canInterceptTraversal(event)) return

      const { destination } = event
      const key = keysByNativeEntry.get(destination.key)
      if (!key || !destination.url) return

      const target = { key, url: new URL(destination.url) }
      const traversal = handlers.intercept(target)

      function clearIntercept() {
        if (intercepted === target) intercepted = undefined
      }

      function abort() {
        clearIntercept()
        traversal.cancel()
      }

      event.signal.addEventListener('abort', abort, { once: true, signal: mountSignal })

      event.intercept({
        scroll: 'manual',
        focusReset: 'manual',
        async precommitHandler() {
          await traversal.prepare()
          traversal.visitSignal.throwIfAborted()
          intercepted = target
        },
        async handler() {
          clearIntercept()
          event.signal.removeEventListener('abort', abort)
          traversal.commit()
        },
      })
    }

    function popstate() {
      const key = browserEntryKey()
      const url = new URL(location.href)
      const target = key ? { key, url } : undefined
      if (intercepted || (url.href === current.url.href && target?.key === current.key)) return

      if (isFragmentChange(url)) handlers.fragment()
      else handlers.traverse(target)
    }

    window.navigation?.addEventListener('navigate', beforeTraversal, { signal: mountSignal })
    window.addEventListener('popstate', popstate, { signal: mountSignal })
  }

  return {
    get current() {
      return current
    },

    /** Track history and scroll events for as long as this document is mounted. */
    mount(signal: AbortSignal, handlers: TraversalHandlers) {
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
      listenForTraversals(signal, handlers)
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

    /** Restore the selected entry once its Flight shell has committed, even if its URL contains a fragment. */
    restoreScroll() {
      window.scrollTo({ ...(scrollPositions.get(current.key) ?? topOfPage), behavior: 'instant' })
    },
  }
}
