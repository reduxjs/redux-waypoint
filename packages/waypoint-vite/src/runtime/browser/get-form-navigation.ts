import type { SubmitEvent } from 'react'

import { isInternalURL } from './link-policy'

/** Native URL encoding normalizes line breaks in both names and values after constructing the entry list. */
function normalizeLineBreaks(text: string) {
  return text.replace(/\r\n?|\n/g, '\r\n')
}

/** Keep successful controls in document order, including interleaved names and the button that submitted the form. */
export function formQuery(entries: FormData) {
  const query = new URLSearchParams()
  for (const [name, value] of entries) {
    query.append(normalizeLineBreaks(name), normalizeLineBreaks(typeof value === 'string' ? value : value.name))
  }

  // Even an empty entry list replaces the action's query with an explicit "?".
  return '?' + query.toString()
}

/** Named controls can shadow form.action, form.target and even form.getAttribute itself. */
function formAttribute(form: HTMLFormElement, name: string): string | null {
  return Element.prototype.getAttribute.call(form, name)
}

/**
 * Read the live attributes after onSubmit.
 * A submitter's formAction is an HTML URL, so the browser's document base applies to it.
 */
export function getFormNavigation(event: SubmitEvent<HTMLFormElement>) {
  if (!event.cancelable || event.nativeEvent.defaultPrevented) return

  const form = event.currentTarget
  const { submitter } = event.nativeEvent
  if (submitter instanceof HTMLInputElement && submitter.type === 'image') return

  const method = submitter?.getAttribute('formmethod') ?? formAttribute(form, 'method')
  if (method?.toLowerCase() !== 'get') return

  const target =
    submitter?.getAttribute('formtarget') ??
    formAttribute(form, 'target') ??
    document.querySelector('base[target]')?.getAttribute('target')
  if (target && target.toLowerCase() !== '_self') return

  const rel = formAttribute(form, 'rel')?.toLowerCase().split(/\s+/)
  if (rel?.includes('external') || rel?.includes('noreferrer')) return

  const action = submitter?.getAttribute('formaction') ?? formAttribute(form, 'action')
  const url = URL.parse(action || document.URL, document.baseURI)
  if (!url || !isInternalURL(url)) return

  // Setting URL.search to "?" can drop the empty query. Keep the exact fragment too, including a bare "#".
  const query = formQuery(new FormData(form, submitter))
  const hash = url.href.indexOf('#')
  const fragment = hash < 0 ? '' : url.href.slice(hash)

  return url.origin + url.pathname + query + fragment
}
