/** Let keyboard navigation continue from a heading, landmark, or fragment without adding a Tab stop. */
function focusContent(element: Element | null) {
  if (!element || !(element instanceof HTMLElement)) return false

  const temporaryTabIndex = element.tabIndex < 0 && !element.hasAttribute('tabindex')
  if (temporaryTabIndex) element.setAttribute('tabindex', '-1')

  element.focus({ preventScroll: true })
  const focused = document.activeElement === element

  if (temporaryTabIndex) {
    const cleanup = () => {
      if (element.getAttribute('tabindex') === '-1') element.removeAttribute('tabindex')
    }

    if (focused) element.addEventListener('blur', cleanup, { once: true })
    else cleanup()
  }

  return focused
}

/** HTML fragments match a literal ID or named anchor first, then its percent-decoded spelling. */
function fragmentTarget(name: string) {
  return document.getElementById(name) ?? Array.from(document.getElementsByName(name)).find((el) => el.tagName === 'A')
}

function decodeFragment(fragment: string) {
  try {
    return decodeURIComponent(fragment)
  } catch {
    // A literal percent sign in an anchor name need not start an escape.
    return fragment
  }
}

/** pushState changes the URL without running the browser's scroll-to-fragment algorithm. */
export function presentPage(previous: URL, url: URL, scroll: boolean | undefined, previousFocus: Element | null) {
  const changedPage = previous.pathname !== url.pathname
  const queryOnly = !changedPage && previous.search !== url.search && !url.href.includes('#')
  const shouldScroll = scroll ?? !queryOnly

  // A destination can place focus itself during the synchronous commit, for example on an autofocus control.
  const shouldFocus = document.activeElement === document.body || document.activeElement === previousFocus

  const fragment = url.hash.slice(1)
  const decoded = decodeFragment(fragment)

  function revealFragment() {
    const target = fragmentTarget(fragment) ?? (fragment !== decoded ? fragmentTarget(decoded) : undefined)
    if (!target?.getClientRects().length) return false

    target.scrollIntoView({ block: 'start', inline: 'nearest' })
    if (shouldFocus) focusContent(target)

    return true
  }

  if (shouldScroll && fragment && revealFragment()) return

  if (changedPage && shouldFocus) {
    const main = document.querySelector('main, [role="main"]')
    const heading = main ? main.querySelector('h1') : document.querySelector('h1')

    if (!focusContent(heading) && !focusContent(main)) focusContent(document.body)
  }

  if (!shouldScroll) return

  window.scrollTo({ left: 0, top: 0, behavior: 'instant' })

  if (!fragment || decoded.toLowerCase() === 'top') return

  return waitForFragment(url, revealFragment)
}

/** A boundary may reveal the target after commit. Stop observing when the visitor takes over or leaves. */
function waitForFragment(url: URL, reveal: () => boolean) {
  const wait = new AbortController()
  const stop = () => wait.abort()
  const { scrollX: left, scrollY: top } = window

  const observer = new MutationObserver(() => {
    // DOM changes can arrive before the scroll event for a visitor's new reading position.
    if (location.href !== url.href || scrollX !== left || scrollY !== top || reveal()) stop()
  })

  observer.observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: ['id', 'name', 'hidden', 'style', 'class'],
  })
  wait.signal.addEventListener('abort', () => observer.disconnect(), { once: true })

  for (const event of ['pointerdown', 'keydown', 'wheel', 'touchstart', 'focusin', 'hashchange']) {
    window.addEventListener(event, stop, { capture: true, passive: true, signal: wait.signal })
  }

  return wait
}
