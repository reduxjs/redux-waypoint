import type { StandardSchemaV1 } from '@standard-schema/spec'

import type { FormFields } from '../actions/form-fields'
import type { Action } from '../modules/action'
import type { ActionArgs, ActionIssue, InputSchemas, ParsedInputs } from '../modules/module-types'
import type { RouteNode } from '../routing/route-tree'
import type { ReportFailure } from './error-reporting'
import type { RouteOccurrence } from './matched-route'
import type { BoundModule, DocumentStore } from './module-binding'

import { preservedFields, readActionField, readFormFields } from '../actions/form-fields'
import {
  actionHeader,
  actionResultHeader,
  actionRevalidateHeader,
  invalidStatus,
  isFormType,
  isJsonType,
  maxBodyBytes,
  readActionIdentity,
  redirectHeader,
} from '../actions/protocol'
import { releaseQueries } from '../internal/query-cache'
import { isAction } from '../modules/action'
import { isPlainRecord } from '../modules/promise-reader'
import { discardResponse } from './loader-execution'
import { copyResponse } from './middleware'
import { waitForRequestWork } from './request-work'
import { setNoStore } from './response-headers'
import { statusDocument } from './status-document'

export type BoundAction = Action<StandardSchemaV1 | undefined, unknown, ActionArgs<InputSchemas, DocumentStore>>

/**
 * An action request that passed the protocol checks. The middleware chain decides whether it runs. Waypoint's fetch
 * reads the answer as `data`. A native form submission shows the answer as a `document`.
 */
export type ActionRequest = { ownerId: string; name: string; input: unknown; body: string; answer: 'data' | 'document' }

/**
 * A native form submission that failed its action's schema. The page it renders shows the issues and only the fields
 * the action preserves.
 */
export type FormSubmission = { owner: string; name: string; issues: readonly ActionIssue[]; values: FormFields }

/**
 * Check an `actions` export when the handler is created. Only its own fields that `action()` returned can run, so a
 * caller can't reach another export or an inherited property.
 */
export function readActions(value: unknown, moduleLabel: string): ReadonlyMap<string, BoundAction> {
  const prototype = typeof value === 'object' && value !== null ? Object.getPrototypeOf(value) : undefined

  if (prototype !== Object.prototype && prototype !== null) {
    throw new TypeError(`${moduleLabel} must export actions as an object of action() declarations.`)
  }

  const actions = new Map<string, BoundAction>()

  for (const name of Object.keys(value as object)) {
    const declared: unknown = Reflect.get(value as object, name)
    if (!isAction<ActionArgs<InputSchemas, DocumentStore>>(declared)) {
      throw new TypeError(`${moduleLabel} must declare action "${name}" with action().`)
    }

    actions.set(name, declared)
  }

  return actions
}

/**
 * Hash the route's kind, pattern and module together with its ancestry. Node IDs are positions in the manifest and
 * can change across deployments. The digest lets the browser identify the same route occurrence across manifests
 * while keeping server module filenames private.
 */
export async function actionOwnerId(routes: readonly RouteNode[], node: RouteNode) {
  const ancestry: [RouteNode['kind'], string, string][] = []

  let current: RouteNode | undefined = node

  while (current) {
    ancestry.unshift([current.kind, current.pattern, current.file])
    current = current.parentId === null ? undefined : routes[current.parentId]
  }

  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(ancestry)))

  return Array.from(new Uint8Array(digest, 0, 16), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Map each route node that declares actions to the ID the browser sends for it. */
export async function collectActionOwnerIds(
  routes: readonly RouteNode[],
  bindings: ReadonlyMap<string, BoundModule>,
): Promise<ReadonlyMap<number, string>> {
  const routesWithActions = routes.filter((node) => bindings.get(node.file)!.actions?.size)

  return new Map(
    await Promise.all(routesWithActions.map(async (node) => [node.id, await actionOwnerId(routes, node)] as const)),
  )
}

/**
 * Waypoint's fetch names the action or component in a header, and another site can't make a browser send that header
 * without a CORS preflight that Waypoint never approves. Trust the browser's own comparison when it sends
 * `Sec-Fetch-Site`, since a proxy can rewrite the Host of the request URL. Otherwise compare hosts only, because a
 * proxy that terminates TLS can change the scheme. A request with neither header comes from a client that no other
 * site directs.
 */
export function isSameOriginCall(request: Request) {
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

/**
 * Any site can submit a form, so a native submission must say it came from this origin. Current browsers send
 * `Sec-Fetch-Site` with requests to HTTPS and localhost. A reload that resubmits the form is `same-origin` in Chromium
 * and `none` in Firefox, which no other site can cause.
 *
 * Without fetch metadata, the `Origin` must match the request URL's whole origin, its scheme and port included, so a
 * page on `http://` can't submit to `https://` on the same host. The hosting adapter decides the request URL, and
 * Waypoint never reads `X-Forwarded-*`. Behind a proxy that terminates TLS, the URL is `http://`, so a browser without
 * fetch metadata can't submit natively there. A missing or opaque origin fails.
 */
function isSameOriginSubmission(request: Request) {
  const site = request.headers.get('Sec-Fetch-Site')
  if (site !== null) return site === 'same-origin' || site === 'none'

  const origin = request.headers.get('Origin')
  if (origin === null) return false

  try {
    return new URL(origin).origin === new URL(request.url).origin
  } catch {
    // An opaque origin is the string "null".
    return false
  }
}

/** Read the body as text, or return undefined once it's larger than an action may send. */
async function readLimitedBody(request: Request, headers: Headers) {
  if (Number(headers.get('Content-Length')) > maxBodyBytes) return undefined
  if (!request.body) return ''

  const reader = request.body.getReader()
  const decoder = new TextDecoder()
  let size = 0
  let text = ''

  const cancel = () => {
    void reader.cancel(request.signal.reason).catch(() => {})
  }
  request.signal.addEventListener('abort', cancel, { once: true })
  try {
    request.signal.throwIfAborted()
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      size += chunk.value.byteLength
      if (size > maxBodyBytes) {
        void reader.cancel().catch(() => {})
        return undefined
      }

      text += decoder.decode(chunk.value, { stream: true })
    }

    return text + decoder.decode()
  } finally {
    request.signal.removeEventListener('abort', cancel)
    reader.releaseLock()
  }
}

/**
 * Check an action request before route middleware runs, and return the error page if it fails. Waypoint's fetch names
 * the action in its header and sends JSON. A cross-site form can't set that header or content type, and a cross-site
 * fetch that sets them needs a CORS preflight that Waypoint never approves. A native form has neither, so it sends
 * URL-encoded fields that name the action, and must come from this site.
 */
export async function readActionRequest(incoming: Request, bodyRequest = incoming): Promise<ActionRequest | Response> {
  const contentType = incoming.headers.get('Content-Type')
  if (!incoming.headers.has(actionHeader) && isFormType(contentType)) return readFormSubmission(incoming, bodyRequest)

  if (!isSameOriginCall(incoming)) return statusDocument(403)
  if (!isJsonType(contentType)) return statusDocument(415)

  const identity = readActionIdentity(incoming.headers.get(actionHeader))
  if (!identity) return statusDocument(400)

  if (bodyRequest.bodyUsed || bodyRequest.body?.locked) return statusDocument(400)
  const body = await waitForRequestWork(readLimitedBody(bodyRequest, incoming.headers), bodyRequest.signal)
  if (body === undefined) return statusDocument(413)

  try {
    return { ...identity, input: body === '' ? undefined : JSON.parse(body), body, answer: 'data' }
  } catch {
    return statusDocument(400)
  }
}

/** Read a native form submission. One field names the action, and the others become the action's input. */
async function readFormSubmission(incoming: Request, bodyRequest: Request): Promise<ActionRequest | Response> {
  if (!isSameOriginSubmission(incoming)) return statusDocument(403)

  if (bodyRequest.bodyUsed || bodyRequest.body?.locked) return statusDocument(400)
  const body = await waitForRequestWork(readLimitedBody(bodyRequest, incoming.headers), bodyRequest.signal)
  if (body === undefined) return statusDocument(413)

  const fields = new URLSearchParams(body)
  const named = [...fields.keys()].flatMap((name) => readActionField(name) ?? [])
  const identity = named.length === 1 ? readActionIdentity(named[0]!) : undefined
  if (!identity) return statusDocument(400)

  return { ...identity, input: readFormFields(fields), body, answer: 'document' }
}

/** Standard Schema paths can use symbols and path segment objects. Send the keys JSON can represent. */
function publicIssue({ message, path }: StandardSchemaV1.Issue): ActionIssue {
  const keys = path?.map((segment) => (typeof segment === 'object' ? segment.key : segment))
  if (!keys?.length) return { message }

  return { message, path: keys.map((key) => (typeof key === 'symbol' ? String(key) : key)) }
}

/** Only an invalid native submission needs a second, separately authorized page request. */
export type ActionOutcome = Response | { invalidSubmission: FormSubmission }

type ActionContext = {
  requireNoStore(): void
  report: ReportFailure
  chain: readonly RouteOccurrence[]
  actionOwnerIds: ReadonlyMap<number, string>
  args: Omit<ActionArgs<InputSchemas, DocumentStore>, keyof ParsedInputs | 'store'>
  createStore(): DocumentStore
  disconnectSignal: AbortSignal
}

/**
 * After a native submission succeeds, send the browser back to the page with a GET, so reloading the page it shows
 * doesn't submit the form again. The handler's result has nowhere to go without a session, so the page reloads its data.
 */
function seeOther(request: Request) {
  const { pathname, search } = new URL(request.url)

  return new Response(null, { status: 303, headers: { Location: pathname + search } })
}

/** Empty forms and omitted call arguments both deliver undefined to a handler without an input schema. */
function validateInput(schema: BoundAction['input'], input: unknown) {
  if (schema) return schema['~standard'].validate(input)
  if (input === undefined || (isPlainRecord(input) && Object.keys(input).length === 0)) return { value: undefined }

  return { issues: [{ message: 'This action does not accept input.' }] }
}

/** A successful native answer tells the hydrated caller that its handler ran, even though it has no action data. */
function nativeActionResponse(response: Response, answer: ActionRequest['answer'], report: (error: unknown) => void) {
  const copy = copyResponse(response, report)
  if (answer === 'data' && copy.ok) copy.headers.set(actionResultHeader, 'native')
  return copy
}

/**
 * Run the named action after every middleware has continued. It must belong to a route in the matched chain, so a
 * layout and an index that share a URL each answer only for their own actions.
 */
export async function runAction(
  actionRequest: ActionRequest,
  { chain, actionOwnerIds, args, createStore, disconnectSignal, report, requireNoStore }: ActionContext,
): Promise<ActionOutcome> {
  const module = chain.find(({ node }) => actionOwnerIds.get(node.id) === actionRequest.ownerId)?.module
  const action = module?.binding.actions?.get(actionRequest.name)
  if (!module || !action) return statusDocument(404)

  const reportAction = (error: unknown) =>
    report(error, { phase: 'action', file: module.file, action: actionRequest.name })
  try {
    const validation = await waitForRequestWork(
      Promise.resolve(validateInput(action.input, actionRequest.input)),
      disconnectSignal,
    )
    if (validation.issues) {
      const issues = validation.issues.map(publicIssue)
      if (actionRequest.answer === 'document') {
        const values = preservedFields(actionRequest.input as FormFields, action.preserve ?? [])
        return { invalidSubmission: { owner: actionRequest.ownerId, name: actionRequest.name, issues, values } }
      }

      requireNoStore()
      return Response.json({ issues }, { status: invalidStatus, headers: { [actionResultHeader]: 'invalid' } })
    }

    // Middleware can answer without waiting for the action, and that answer can end while an asynchronous schema runs.
    // Nothing would send this result, so start no mutation for it.
    if (args.request.signal.aborted) return statusDocument(500)

    const store = createStore()
    const run = async () => action.handler(validation.value, { ...module.inputs, ...args, store })
    const running = run()

    // A disconnect stops the wait, but the handler keeps running. Its queries stay live until it finishes.
    const release = (result: unknown) => {
      releaseQueries(store)
      if (disconnectSignal.aborted && result instanceof Response) discardResponse(result)
    }

    void running.then(release, release)

    const data = await waitForRequestWork(running, disconnectSignal).catch((error: unknown) => {
      if (error instanceof Response && !disconnectSignal.aborted) return error
      throw error
    })

    if (data instanceof Response) return nativeActionResponse(data, actionRequest.answer, reportAction)
    if (actionRequest.answer === 'document') return seeOther(args.request)

    // Without JavaScript, the page always loads again. Waypoint's fetch refreshes it unless the action declines.
    const headers = new Headers({ [actionResultHeader]: 'success' })
    if (action.revalidate === false) headers.set(actionRevalidateHeader, 'none')

    requireNoStore()
    return Response.json({ data }, { headers })
  } catch (error) {
    if (disconnectSignal.aborted || error instanceof Response) throw error

    reportAction(error)
    return statusDocument(500)
  }
}

/**
 * A browser repeats a form's POST for a 307 or 308 redirect. An action's redirect shows the next page, so a native
 * submission follows any redirect with a GET, as Waypoint's fetch does. Keep the other headers, such as cookies.
 */
export function withSeeOther(response: Response): Response {
  const location = response.headers.get('Location')
  if (response.status < 300 || response.status >= 400 || response.status === 303 || location === null) return response

  void response.body?.cancel().catch(() => {})

  const headers = new Headers(response.headers)
  for (const name of ['Content-Type', 'Content-Length']) headers.delete(name)

  return new Response(null, { status: 303, headers })
}

/**
 * A manual browser fetch can't read a redirect's Location. Return it verbatim in Waypoint's response header
 * and keep the other headers, including cookies.
 */
export function withVisibleRedirect(response: Response): Response {
  const location = response.headers.get('Location')
  if (response.status < 300 || response.status >= 400 || location === null) return response

  void response.body?.cancel().catch(() => {})

  const headers = new Headers(response.headers)
  // A redirect carries its own result, even if middleware set action result headers.
  for (const name of ['Location', 'Content-Type', 'Content-Length', actionResultHeader, actionRevalidateHeader])
    headers.delete(name)
  headers.set(redirectHeader, location)
  setNoStore(headers)

  return new Response(null, { status: 204, headers })
}
