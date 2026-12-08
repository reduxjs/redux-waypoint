import type { LoaderAnswer, PageOptions } from './load-module'

import { discardResponse } from './load-module'
import { copyResponse } from './middleware'
import { isCachePolicy, varyOn } from './response-headers'

/** The deepest route's status and the merged headers that the routes chose for the page they render. */
export type PageAnswer = PageOptions & {
  kind: 'page'
  /**
   * A declaring route's loader failed and no Error view can show the failure, so a GET answers 500. HEAD answers
   * without rendering, so it needs to know.
   */
  unshownFailure: boolean
}

/**
 * What the routes that export `loaderResponse` decided once their loaders' top-level results settled: a native
 * Response from one of them that answers in place of the page, or the page's status and headers.
 */
export type RouteAnswer = { kind: 'response'; response: Response } | PageAnswer

/** A declaring route's answer, and whether an Error view can show its loader's failure. */
export type DeclaringRoute = { answer: LoaderAnswer | Promise<LoaderAnswer>; hasErrorView: boolean }

/**
 * Add a deeper route's headers to the headers of the routes above it. Its value of a header replaces theirs, but
 * every `Set-Cookie` value is sent, and `Vary` lists every field that any route varies on.
 */
function mergeHeaders(target: Headers, source: Headers, skip: (name: string) => boolean = () => false) {
  for (const [name, value] of source) {
    if (skip(name)) continue

    if (name === 'set-cookie') target.append(name, value)
    else if (name === 'vary') varyOn(target, value)
    else target.set(name, value)
  }
}

/**
 * The Response keeps its own headers and gains the cookies of the declaring routes above it. Browsers apply cookies
 * in order, so its own come last: a Response that signs the visitor out wins over a route above it that renewed the
 * session.
 */
function withCookiesAbove(response: Response, cookies: readonly string[]) {
  // A Response from `Response.redirect()` has immutable headers, and one that can't be copied answers 500.
  const copy = copyResponse(response)
  if (cookies.length === 0) return copy

  const own = copy.headers.getSetCookie()
  copy.headers.delete('Set-Cookie')
  for (const cookie of [...cookies, ...own]) copy.headers.append('Set-Cookie', cookie)

  return copy
}

/** Nothing sends a Response that a loader answers with after Waypoint stopped waiting for it. */
export function discardAnswer(pending: LoaderAnswer | RouteAnswer | Promise<LoaderAnswer | RouteAnswer>) {
  void Promise.resolve(pending).then(
    (answer) => {
      if (answer.kind === 'response') discardResponse(answer.response)
    },
    () => {},
  )
}

/**
 * Wait for each declaring route's loader in chain order. The outermost route that answers with a native Response
 * wins, even if a deeper one settles first, so the answer never depends on timing. The routes below it can't change
 * the answer, so the response doesn't wait for them. Otherwise, the deepest route's status wins and the headers merge
 * from the root down.
 */
export async function answerRoutes(routes: readonly DeclaringRoute[]): Promise<RouteAnswer> {
  const page: PageAnswer = { kind: 'page', headers: new Headers(), unshownFailure: false }

  for (const [index, { answer: pending, hasErrorView }] of routes.entries()) {
    const answer = await pending

    if (answer.kind === 'response') {
      for (const below of routes.slice(index + 1)) discardAnswer(below.answer)

      return { kind: 'response', response: withCookiesAbove(answer.response, page.headers.getSetCookie()) }
    }

    if (answer.kind === 'failed') {
      page.unshownFailure ||= !hasErrorView
      continue
    }

    if (answer.status) page.status = answer.status
    mergeHeaders(page.headers, answer.headers)
  }

  return page
}

/**
 * Give the rendered page its routes' status and headers. A renderer marks a Flight response `no-store`, and it stays
 * that way: no cache may keep it, whatever the routes chose for the document.
 */
export function withPageOptions(rendered: Response, options: PageOptions): Response {
  const headers = new Headers(rendered.headers)
  const noStore = /\bno-store\b/i.test(rendered.headers.get('Cache-Control') ?? '')

  mergeHeaders(headers, options.headers, (name) => noStore && (name === 'cache-control' || isCachePolicy(name)))

  const status = options.status ?? { status: rendered.status, statusText: rendered.statusText }

  return new Response(rendered.body, { ...status, headers })
}
