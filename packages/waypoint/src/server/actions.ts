import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { Action } from '../modules/action'
import type { ActionArgs, ActionIssue, InputSchemas, ParsedInputs } from '../modules/module-types'
import type { RouteNode } from '../routing/route-tree'
import type { BoundModule, DocumentStore } from './module-binding'

import {
  actionHeader,
  invalidStatus,
  isJsonType,
  maxBodyBytes,
  readActionIdentity,
  redirectHeader,
} from '../actions/protocol'
import { releaseQueries } from '../internal/query-cache'
import { isAction } from '../modules/action'
import { waitForRequestWork } from './request-work'
import { statusDocument } from './status-document'

export type BoundAction = Action<StandardSchemaV1, unknown, ActionArgs<InputSchemas, DocumentStore>>

/** An action request that passed the protocol checks. The middleware chain decides whether it runs. */
export type ActionCall = { owner: string; name: string; input: unknown; body: string }

const noStore = { 'Cache-Control': 'no-store' }

/**
 * Check an `actions` export when the handler is created. Only its own fields that `action()` returned can run, so a
 * caller can't reach another export or an inherited property.
 */
export function readActions(value: unknown, owner: string): ReadonlyMap<string, BoundAction> {
  const prototype = typeof value === 'object' && value !== null ? Object.getPrototypeOf(value) : undefined

  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError(`${owner} must export actions as an object of action() declarations.`)
  }

  const actions = new Map<string, BoundAction>()

  for (const name of Object.keys(value as object)) {
    const declared: unknown = Reflect.get(value as object, name)
    if (!isAction<ActionArgs<InputSchemas, DocumentStore>>(declared)) {
      throw new TypeError(`${owner} must declare action "${name}" with action().`)
    }

    actions.set(name, declared)
  }

  return actions
}

/**
 * Name a route node for the browser by a digest of its kind, pattern and module and those of its ancestors. A node ID
 * is a position in the manifest, so a page rendered before a deploy could use it to name another route. A name from an
 * earlier manifest matches only a node with the same ancestry, whose module and middleware are the same. The digest
 * doesn't reveal module names.
 */
export async function actionOwner(routes: readonly RouteNode[], node: RouteNode) {
  const ancestry: [RouteNode['kind'], string, string][] = []

  let current: RouteNode | undefined = node

  while (current) {
    ancestry.unshift([current.kind, current.pattern, current.file])
    current = current.parentId === null ? undefined : routes[current.parentId]
  }

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(ancestry)))

  return Array.from(new Uint8Array(digest, 0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Name each route node whose module declares actions, by its node ID. */
export async function nameActionOwners(
  routes: readonly RouteNode[],
  bindings: ReadonlyMap<string, BoundModule>,
): Promise<ReadonlyMap<number, string>> {
  const owners = routes.filter((node) => bindings.get(node.file)!.actions?.size)

  return new Map(await Promise.all(owners.map(async (node) => [node.id, await actionOwner(routes, node)] as const)))
}

/**
 * A browser sends `Sec-Fetch-Site` when it supports it, and `Origin` with every POST. Trust the browser's own
 * comparison when it sends one, since a proxy can rewrite the Host of the request URL. Otherwise compare hosts only,
 * because a proxy that terminates TLS can change the scheme. A client without either header isn't a browser that
 * another site could direct.
 */
function isSameOrigin(request: Request) {
  const site = request.headers.get('Sec-Fetch-Site')
  if (site !== null) return site === 'same-origin'

  const origin = request.headers.get('Origin')
  if (origin === null) return true

  try {
    return new URL(origin).host === new URL(request.url).host
  } catch {
    // An opaque origin is the string "null".
    return false
  }
}

/** Read the body as text, or return undefined once it's larger than an action may send. */
async function readLimitedBody(request: Request) {
  if (Number(request.headers.get('Content-Length')) > maxBodyBytes) return undefined
  if (!request.body) return ''

  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let text = ''

  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    size += chunk.value.byteLength
    if (size > maxBodyBytes) {
      void reader.cancel().catch(() => {})
      return undefined
    }

    text += decoder.decode(chunk.value, { stream: true })
  }

  return text + decoder.decode()
}

/**
 * Check an action request before any middleware runs: it must come from this site, name an action and send JSON.
 * Return the error page otherwise. A cross-site form can't set the identity header or the JSON content type, and a
 * cross-site fetch that sets them needs a CORS preflight that Waypoint never approves.
 */
export async function readActionCall(incoming: Request): Promise<ActionCall | Response> {
  if (!isSameOrigin(incoming)) return statusDocument(403)
  if (!isJsonType(incoming.headers.get('Content-Type'))) return statusDocument(415)

  const identity = readActionIdentity(incoming.headers.get(actionHeader))
  if (!identity) return statusDocument(400)

  const body = await waitForRequestWork(readLimitedBody(incoming), incoming.signal)
  if (body === undefined) return statusDocument(413)

  try {
    return { ...identity, input: body === '' ? undefined : JSON.parse(body), body }
  } catch {
    return statusDocument(400)
  }
}

/** Standard Schema paths can use symbols and path segment objects. Send the keys JSON can represent. */
function publicIssue({ message, path }: StandardSchemaV1.Issue): ActionIssue {
  const keys = path?.map((segment) => (typeof segment === 'object' ? segment.key : segment))
  if (!keys?.length) return { message }

  return { message, path: keys.map((key) => (typeof key === 'symbol' ? String(key) : key)) }
}

type ActionContext = {
  chain: readonly RouteNode[]
  owners: ReadonlyMap<number, string>
  bindings: ReadonlyMap<string, BoundModule>
  inputsByFile: ReadonlyMap<string, ParsedInputs>
  args: Omit<ActionArgs<InputSchemas, DocumentStore>, keyof ParsedInputs | 'store'>
  createStore(): DocumentStore
  signal: AbortSignal
}

/**
 * Run the named action after every middleware has continued. It must belong to a route in the matched chain, so a
 * layout and an index that share a URL each answer only for their own actions. A thrown Response, like an abort,
 * propagates so the middleware chain answers with it.
 */
export async function runAction(
  call: ActionCall,
  { chain, owners, bindings, inputsByFile, args, createStore, signal }: ActionContext,
): Promise<Response> {
  const owner = chain.find((node) => owners.get(node.id) === call.owner)
  const action = owner && bindings.get(owner.file)!.actions?.get(call.name)
  if (!owner || !action) return statusDocument(404)

  const validation = await waitForRequestWork(Promise.resolve(action.input['~standard'].validate(call.input)), signal)
  if (validation.issues) {
    return Response.json({ issues: validation.issues.map(publicIssue) }, { status: invalidStatus, headers: noStore })
  }

  // Middleware can answer without waiting for the action, and that answer can end while an asynchronous schema runs.
  // Nothing would send this result, so start no mutation for it.
  if (args.request.signal.aborted) return statusDocument(500)

  const store = createStore()
  const run = async () => action.handler(validation.value, { ...inputsByFile.get(owner.file)!, ...args, store })
  const running = run()

  // A disconnect stops the wait, but the handler keeps running. Its queries stay live until it finishes.
  const release = () => releaseQueries(store)
  void running.then(release, release)

  try {
    const data = await waitForRequestWork(running, signal)

    return Response.json({ data }, { headers: noStore })
  } catch (error) {
    if (signal.aborted || error instanceof Response) throw error

    console.error(error)
    return statusDocument(500)
  }
}

/**
 * The browser's fetch doesn't follow an action's redirect, so it couldn't read where the redirect goes. Answer with
 * the location in a header instead, and keep the other headers, such as cookies.
 */
export function withVisibleRedirect(response: Response): Response {
  const location = response.headers.get('Location')
  if (response.status < 300 || response.status >= 400 || location === null) return response

  void response.body?.cancel().catch(() => {})

  const headers = new Headers(response.headers)
  for (const name of ['Location', 'Content-Type', 'Content-Length']) headers.delete(name)
  headers.set(redirectHeader, location)
  headers.set('Cache-Control', 'no-store')

  return new Response(null, { status: 204, headers })
}
