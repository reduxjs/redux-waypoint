import type { ParsedInputs, PendingProps } from '../modules/module-types'
import type { PromiseReader } from '../modules/promise-reader'
import type { DocumentRendering, RequestContext } from '../request-context'
import type { RouteMatch } from '../routing/match-routes'
import type { RouteState } from '../store'
import type { FormSubmission } from './actions'
import type { ComponentCall, IsLoadable } from './component-requests'
import type { BoundModule, DocumentState, DocumentStore } from './module-binding'
import type { RoutePresentation } from './module-runtime'
import type { ActivePage, RenderLifetime } from './request-lifetime'
import type { PageAnswer, RouteAnswer } from './route-answer'

import { createPromiseReader } from '../modules/promise-reader'
import { documentNonce, documentRendering } from '../request-context'
import { presentRouteModules } from './module-runtime'
import { replaceFailedBody, withoutStorage } from './request-lifetime'
import { waitForRequestWork } from './request-work'
import { prepareRouteAnswer, withPageOptions } from './route-answer'
import { htmlHeaders, statusDocument } from './status-document'

/** The matched routes, inputs, and store for this request, plus the signals the renderer waits on. */
export interface MatchedDocument {
  reader: PromiseReader
  rawInputs: PendingProps
  /** Aborts when the renderer finishes selecting views, or when the page response ends or middleware discards it. */
  selectionSignal: AbortSignal
  /**
   * Settles when a failure that no ErrorBoundary can show is known, so a document that hasn't sent its HTML shell can
   * still answer 500.
   */
  rootFailure: Promise<null>
  initialState: DocumentState
  routes: RoutePresentation[]
  store: DocumentStore
  /** Server-only values that middleware set. Managed component loaders read them too. */
  context: RequestContext
  /** Wake suspended routes so they can read their current selections. */
  waitForChange(): Promise<void>
  /** The native form submission this page answers because it failed its action's schema. */
  submission?: FormSubmission | undefined
  /** How the page's HTML arrives, as middleware left `documentRendering` when the loaders started. */
  rendering: DocumentRendering
}

export type RenderDocument = (
  document: MatchedDocument,
  lifetime: RenderLifetime,
  request: Request,
) => Promise<Response | null>

/**
 * What a component the browser asked for loads with: the matched route's raw inputs, the sealed context and a store of
 * its own. No route loader runs for it.
 */
export type ComponentDocument = Pick<MatchedDocument, 'reader' | 'rawInputs' | 'selectionSignal' | 'store' | 'context'>

/** The renderer that answers component requests, and the components the browser may ask for. */
export interface ComponentEndpoint {
  isLoadable: IsLoadable
  render(
    call: ComponentCall,
    component: ComponentDocument,
    lifetime: RenderLifetime,
    request: Request,
  ): Promise<Response>
}

/**
 * A page that fails before it responds keeps the headers its routes chose, as one that fails after it responds does.
 */
function failurePage(answer: PageAnswer) {
  return replaceFailedBody(new Response(null, { headers: answer.headers }))
}

/** The page that answers an invalid form submission reports that the server didn't accept the fields. */
function asInvalidSubmission(response: Response) {
  if (response.status !== 200) return response

  return new Response(response.body, { status: 422, statusText: 'Unprocessable Content', headers: response.headers })
}

export interface MatchedRoute {
  match: RouteMatch
  rawInputs: PendingProps
  inputs: ReadonlyMap<string, ParsedInputs>
  state: RouteState
}

export interface PageApplication {
  bindings: ReadonlyMap<string, BoundModule>
  actionOwners: Promise<ReadonlyMap<number, string>>
  browserFiles: ReadonlySet<string>
  render: RenderDocument
}

/** Middleware sees the same cache restriction on next() that the final document must carry. */
function protectDocument(page: ActivePage, rendered: Response) {
  if (
    page.context.get(documentNonce) !== undefined &&
    rendered.headers.get('Content-Type')?.split(';')[0] === 'text/html'
  ) {
    page.nonceDocument = true
    return withoutStorage(rendered)
  }

  return rendered
}

/** Component requests render against the route's inputs without running its loaders. */
export async function renderComponent(
  page: ActivePage,
  rawInputs: PendingProps,
  call: ComponentCall,
  endpoint: ComponentEndpoint,
): Promise<Response> {
  const { selectionSignal, store, context, lifetime } = page
  const document = { reader: createPromiseReader(), rawInputs, selectionSignal, store, context }

  let response: Response
  try {
    response = await endpoint.render(call, document, lifetime, page.request)
  } catch (error) {
    if (page.disconnectSignal.aborted) throw error

    lifetime.onError(error)
    return statusDocument(500)
  }

  return page.respond(response)
}

/**
 * Wait for top-level loader results before choosing the status and headers. Deferred fields belong to the body.
 * HEAD prepares the same answer without rendering. A native loader Response also bypasses the renderer.
 */
export async function renderPage(
  app: PageApplication,
  page: ActivePage,
  route: MatchedRoute,
  submission?: FormSubmission,
): Promise<Response> {
  const { bindings, actionOwners, browserFiles, render } = app
  const { store, selectionSignal, context, lifetime } = page
  const { match, rawInputs, inputs } = route
  const initialState = store.getState()

  const loaderArgs = { request: page.request, params: match.params, store, context }
  const preparation = prepareRouteAnswer(match.chain, bindings, inputs, loaderArgs, lifetime.report)

  let answer: RouteAnswer

  try {
    answer = await waitForRequestWork(preparation.answer, lifetime.signal)
  } catch (error) {
    // The page ended first, so nothing sends a Response that a loader answers with later.
    preparation.discard()
    if (page.disconnectSignal.aborted) throw error

    lifetime.onError(error)
    return statusDocument(500)
  }

  // A route's native Response answers in place of the page, so nothing renders. The loaders share the page's
  // request, and the Response's body may still depend on its signal, so like a page body it owns the page's work
  // until it ends. A Response without a body, such as a redirect, ends that work now.
  if (answer.kind === 'response') return page.respond(answer.response)

  page.loaderFailed = answer.failed

  // The loaders' deferred work stops with the page's, and preparation already observed their deferred fields.
  if (page.request.method === 'HEAD') {
    page.end()
    if (answer.unshownFailure) return failurePage(answer)

    return withPageOptions(protectDocument(page, new Response(null, { headers: htmlHeaders })), answer)
  }

  const routeModules = presentRouteModules(
    match.chain,
    bindings,
    inputs,
    answer.outcomes,
    loaderArgs,
    preparation.reader,
    selectionSignal,
    await actionOwners,
    browserFiles,
    lifetime.report,
  )
  const document: MatchedDocument = {
    ...routeModules,
    reader: preparation.reader,
    initialState,
    store,
    rawInputs,
    selectionSignal,
    context,
    submission,
    rendering: context.get(documentRendering),
  }

  let response: Response | null

  try {
    response = await render(document, lifetime, page.request)
  } catch (error) {
    if (page.disconnectSignal.aborted) throw error

    lifetime.onError(error)
    return failurePage(answer)
  }

  // No route can present the failure. End the loaders' work now instead of when the 500 page is sent.
  if (!response) {
    page.end()
    return failurePage(answer)
  }

  // An invalid submission's page keeps the renderer's status, which becomes 422, with the routes' headers.
  const answered = withPageOptions(protectDocument(page, response), submission ? { headers: answer.headers } : answer)

  return page.respond(submission ? asInvalidSubmission(answered) : answered, () => failurePage(answer))
}
