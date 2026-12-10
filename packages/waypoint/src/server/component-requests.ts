import { serializeComponentInputs } from '../modules/component-inputs'
import {
  componentHeader,
  componentPropsHeader,
  maxComponentHeaderLength,
  refreshComponentsHeader,
} from '../modules/component-protocol'
import { isSameOriginCall } from './actions'
import { statusDocument } from './status-document'

/** A component the browser asked for, by its filename, with the caller's props in their normalized form. */
export type ComponentCall = { file: string; caller: string }

/** Whether the browser may ask for this component. Only a component with a `props` schema can load this way. */
export type IsLoadable = (file: string) => boolean

function decode(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return undefined
  }
}

/**
 * Normalize props the browser sent the way the component's caller would. The result must be a plain record without the
 * names Waypoint supplies. The props are still untrusted: the component's schema checks them before its loader runs.
 */
function readCaller(encoded: unknown) {
  if (typeof encoded !== 'string') return undefined

  try {
    const props: unknown = JSON.parse(encoded)
    if (typeof props !== 'object' || props === null || Array.isArray(props)) return undefined

    return serializeComponentInputs(props as Record<string, unknown>)
  } catch {
    return undefined
  }
}

/**
 * Check a component request before route middleware runs, and return the error page if it fails. Like an action call,
 * the request names the component in a header that another site can't send without a CORS preflight. Only a GET loads
 * a component, so middleware sees the same method as for the page.
 */
export function readComponentCall(incoming: Request, isLoadable: IsLoadable): ComponentCall | Response {
  if (incoming.method !== 'GET') return new Response(null, { status: 405, headers: { Allow: 'GET' } })
  if (!isSameOriginCall(incoming)) return statusDocument(403)

  const name = incoming.headers.get(componentHeader) ?? ''
  const props = incoming.headers.get(componentPropsHeader)
  if (name.length > maxComponentHeaderLength || (props?.length ?? 0) > maxComponentHeaderLength) {
    return statusDocument(431)
  }

  const file = decode(name)
  if (file === undefined || !isLoadable(file)) return statusDocument(404)

  const caller = props === null ? undefined : readCaller(decode(props))
  if (caller === undefined) return statusDocument(400)

  return { file, caller }
}

/**
 * Read the components a refresh asks the server to render. The list only adds work the browser could ask for one
 * component at a time, so the refresh skips entries that aren't loadable or well formed.
 */
export function readRefreshComponents(request: Request, isLoadable: IsLoadable): ComponentCall[] {
  const header = request.headers.get(refreshComponentsHeader)
  if (header === null || header.length > maxComponentHeaderLength) return []

  let entries: unknown
  try {
    entries = JSON.parse(decode(header) ?? '')
  } catch {
    return []
  }

  if (!Array.isArray(entries)) return []

  return entries.flatMap((entry: unknown) => {
    if (!Array.isArray(entry) || entry.length !== 2) return []

    const [file, props] = entry as unknown[]
    if (typeof file !== 'string' || !isLoadable(file)) return []

    const caller = readCaller(props)
    return caller === undefined ? [] : [{ file, caller }]
  })
}
