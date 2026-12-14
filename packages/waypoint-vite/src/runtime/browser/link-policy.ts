import type { MouseEvent } from 'react'

/** URL.hash is empty for both an absent fragment and an explicit "#". */
export function isFragmentOf(url: URL, href: string) {
  return url.href.includes('#') && url.href.split('#', 1)[0] === href.split('#', 1)[0]
}

/** Other schemes and fragments of the current address keep this document. */
export function loadsDocument(url: URL) {
  return /^https?:$/.test(url.protocol) && !isFragmentOf(url, location.href)
}

/** Only same-origin HTTP(S) destinations without credentials can use the Flight transport. */
export function isInternalURL(url: URL) {
  return url.origin === location.origin && /^https?:$/.test(url.protocol) && !url.username && !url.password
}

/** During a fallback traversal the address bar can move before Flight replaces the visible page. */
export function usesNativeNavigation(url: URL, visible: URL) {
  return !isInternalURL(url) || (isFragmentOf(url, location.href) && isFragmentOf(url, visible.href))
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

/** Downloads, modified clicks and links to another browsing context leave the current visit alone. */
export function linkNavigation(event: MouseEvent<HTMLAnchorElement>, visible: URL) {
  if (!isPlainPrimaryClick(event)) return

  const link = event.currentTarget
  const target = link.getAttribute('target') ?? document.querySelector('base[target]')?.getAttribute('target')
  if (link.hasAttribute('download') || (target && target.toLowerCase() !== '_self')) return

  const url = new URL(link.href)
  const native = target != null || usesNativeNavigation(url, visible) || hasNativeLinkBehavior(link)
  return { url, native }
}
