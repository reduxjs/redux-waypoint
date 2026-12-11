import type { LoaderArgs } from '../modules/module-types'
import type { RouteNode } from '../routing/route-tree'
import type { ReportFailure } from './error-reporting'
import type { PageOptions, RouteOutcome } from './load-module'
import type { DocumentStore } from './module-binding'
import type { MatchedModule } from './route-inputs'

import { createPromiseReader } from '../modules/promise-reader'
import { discardResponse, startRouteLoader } from './load-module'
import { copyResponse } from './middleware'
import { varyOn } from './response-headers'

/** A route loader's outcome when the page renders: its record, or the failure that its ErrorBoundary shows. */
export type LoadedModule = MatchedModule & { outcome: Exclude<RouteOutcome, { kind: 'response' }> }

/**
 * The deepest route's status and the merged headers the routes chose. A loader failure requires no-store
 * when the request delivers the page.
 */
export type PageAnswer = PageOptions & {
  kind: 'page'
  /** A route's loader failed, so no cache may keep the page, whatever headers middleware sets on it. */
  failed: boolean
  /** A route's loader failed where no ErrorBoundary can show the failure, so a document or HEAD answers 500. */
  unshownFailure: boolean
  /** Each matched file's settled outcome, for its views and selectors. */
  modules: ReadonlyMap<string, LoadedModule>
}

/**
 * What the matched routes decided once their loaders' top-level results settled: a native Response from one of them
 * that answers in place of the page, or the page's status and headers.
 */
export type RouteAnswer = { kind: 'response'; response: Response } | PageAnswer

/** A matched file whose loader has started, and whether an ErrorBoundary can show its failure. */
type StartedRoute = { module: MatchedModule; outcome: RouteOutcome | Promise<RouteOutcome>; hasErrorView: boolean }

/**
 * Add a deeper route's headers to the headers of the routes above it. Its value of a header replaces theirs, but
 * every `Set-Cookie` value is sent, and `Vary` lists every field that any route varies on.
 */
function mergeHeaders(target: Headers, source: Headers) {
  for (const [name, value] of source) {
    if (name === 'set-cookie') target.append(name, value)
    else if (name === 'vary') varyOn(target, value)
    else target.set(name, value)
  }
}

/**
 * The Response keeps its own headers and gains the cookies of the routes above it. Browsers apply cookies in order, so
 * its own come last: a Response that signs the visitor out wins over a route above it that renewed the session.
 */
function withCookiesAbove(response: Response, cookies: readonly string[], report: (error: unknown) => void) {
  // A Response from `Response.redirect()` has immutable headers, and one that can't be copied answers 500.
  const copy = copyResponse(response, report)
  if (cookies.length === 0) return copy

  const own = copy.headers.getSetCookie()
  copy.headers.delete('Set-Cookie')
  for (const cookie of [...cookies, ...own]) copy.headers.append('Set-Cookie', cookie)

  return copy
}

/** Nothing sends a Response that a loader answers with after Waypoint stopped waiting for it. */
function discardOutcome(pending: RouteOutcome | RouteAnswer | Promise<RouteOutcome | RouteAnswer>) {
  void Promise.resolve(pending).then(
    (outcome) => {
      if (outcome.kind === 'response') discardResponse(outcome.response)
    },
    () => {},
  )
}

/**
 * Wait for each route's loader in chain order. The outermost route that answers with a native Response wins, even if a
 * deeper one settles first, so the answer never depends on timing. The routes below it can't change the answer, so the
 * response doesn't wait for them, and their failures aren't logged. Otherwise, the deepest route's status wins and the
 * headers merge from the root down.
 */
async function answerRoutes(
  routes: readonly StartedRoute[],
  signal: AbortSignal,
  report: ReportFailure,
): Promise<RouteAnswer> {
  const modules = new Map<string, LoadedModule>()
  const page: PageAnswer = { kind: 'page', headers: new Headers(), failed: false, unshownFailure: false, modules }

  for (const [index, { module, outcome: pending, hasErrorView }] of routes.entries()) {
    const reportLoader = (error: unknown) => report(error, { phase: 'loader', file: module.file })
    const outcome = await pending

    if (outcome.kind === 'response') {
      for (const below of routes.slice(index + 1)) discardOutcome(below.outcome)

      return {
        kind: 'response',
        response: withCookiesAbove(outcome.response, page.headers.getSetCookie(), reportLoader),
      }
    }

    modules.set(module.file, { ...module, outcome })

    if (outcome.kind === 'failed') {
      // Once the page has ended, a loader that uses its signal can fail because of it.
      if (!signal.aborted) reportLoader(outcome.error)
      page.failed = true
      page.unshownFailure ||= !hasErrorView
      continue
    }

    if (outcome.status) page.status = outcome.status
    mergeHeaders(page.headers, outcome.headers)
  }

  return page
}

/**
 * Start one loader per distinct matched file, all at once, so no loader waits for the one above it. The page's status
 * and headers can't change once the response starts, so `answer` waits for every loader's top-level result. Work a
 * loader awaits decides the response, and the deferred fields of its record don't.
 *
 * A route's first occurrence in the chain decides whether an ErrorBoundary can show its loader's failure. Waypoint logs
 * each failure that decides the answer once, whether or not the page renders. Call `discard` if the page stops waiting
 * for `answer`.
 */
export function prepareRouteAnswer(
  chain: readonly RouteNode[],
  modules: ReadonlyMap<string, MatchedModule>,
  loaderArgs: Pick<LoaderArgs<unknown, DocumentStore>, 'params' | 'request' | 'store' | 'context'>,
  report: ReportFailure,
) {
  const reader = createPromiseReader()
  const routes: StartedRoute[] = []
  let hasErrorView = false

  for (const [depth, { file }] of chain.entries()) {
    const module = modules.get(file)!
    hasErrorView ||= module.binding.ErrorBoundary !== undefined
    if (module.firstDepth !== depth) continue

    const outcome = startRouteLoader(file, module.binding.loader, { ...loaderArgs, ...module.inputs }, reader)
    routes.push({ module, outcome, hasErrorView })
  }

  const answer = answerRoutes(routes, loaderArgs.request.signal, report)

  function discard() {
    for (const route of routes) discardOutcome(route.outcome)
    discardOutcome(answer)
  }

  return { reader, answer, discard }
}

/** Merge route metadata before applying the framework's required cache restriction. */
export function withPageOptions(rendered: Response, options: PageOptions): Response {
  const headers = new Headers(rendered.headers)
  mergeHeaders(headers, options.headers)

  const status = options.status ?? { status: rendered.status, statusText: rendered.statusText }

  return new Response(rendered.body, { ...status, headers })
}
