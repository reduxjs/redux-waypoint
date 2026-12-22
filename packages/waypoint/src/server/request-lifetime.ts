import type { RequestContext } from '../request-context'
import type { ReportFailure } from './error-reporting'
import type { DocumentStore } from './module-binding'

import { releaseQueries } from '../internal/query-cache'
import { discardResponse } from '../modules/response'
import { copyResponse } from './middleware'
import { bodyHeaders, setNoStore } from './response-headers'
import { statusDocument } from './status-document'

export interface RenderLifetime {
  /**
   * Let routes and middleware choose cache headers by default. Call before returning a representation that must
   * stay out of caches, even if middleware later relabels the response or forwards its bytes in another stream.
   */
  requireNoStore(): void
  /** Report a failure without ending the page's remaining work. */
  report: ReportFailure
  /**
   * Aborts on disconnect, a rendering failure, the end of the page response's body, or when middleware discards the
   * page response.
   */
  signal: AbortSignal
  /** End rendering after a failure whose original cause has already been reported. */
  failRender(): void
  /** Log the rendering error and stop any work still running for the page. */
  onError(error: unknown): void
  /** Stop observing selections. Deferred loader fields can keep streaming. */
  finishSelections(): void
}

/**
 * A body owns its work through its last byte, including deferred Flight data sent after the HTML renderer is ready.
 * End that work on EOF, stream failure or cancellation. `onRead` runs when the body's consumer first asks for data.
 */
function responseBody(
  stream: ReadableStream<Uint8Array>,
  signal: AbortSignal,
  work: AbortController,
  onRead?: () => void,
  onFailure?: (error: unknown) => void,
) {
  const reader = stream.pipeThrough(new TransformStream<Uint8Array, Uint8Array>(), { signal }).getReader()

  function endWork(reason?: unknown) {
    reader.releaseLock()
    work.abort(reason)
  }

  return new ReadableStream<Uint8Array>(
    {
      /** Forward each chunk. A read failure or the end of the stream also ends the body's work. */
      async pull(controller) {
        onRead?.()

        try {
          const { done, value } = await reader.read()
          if (!done) {
            controller.enqueue(value)
            return
          }

          controller.close()
          endWork()
        } catch (error) {
          if (!signal.aborted) onFailure?.(error)
          controller.error(error)
          endWork(error)
        }
      },

      /** Canceling the body must also abort its work, even if the incoming request is still connected. */
      cancel(reason) {
        const canceled = reader.cancel(reason)
        endWork(reason)

        return canceled
      },
    },
    // Pull only when the consumer reads, so the body never reads ahead and `onRead` reports a real read.
    { highWaterMark: 0 },
  )
}

/** Keep the status and headers. The copy's headers can change even if the original's are immutable. */
function withoutBody(response: Response) {
  discardResponse(response)
  return new Response(null, response)
}

/**
 * Answer with a 500 page in place of a response whose body can't finish. Keep the headers middleware and routes set,
 * such as cookies, security headers and `Vary`, but not those that describe the discarded body. They chose their cache
 * policy for a successful page, so the 500 page drops that policy and is never stored.
 */
export function replaceFailedBody(response: Response) {
  discardResponse(response)

  const failure = statusDocument(500)
  for (const [name, value] of response.headers) {
    if (!bodyHeaders.has(name)) failure.headers.append(name, value)
  }
  setNoStore(failure.headers)

  return failure
}

/** Copy a bodyless GET or HEAD request with another signal. A copy with options would otherwise lose the referrer. */
function withSignal(request: Request, signal: AbortSignal): Request {
  return new Request(request, { signal, referrer: request.referrer, referrerPolicy: request.referrerPolicy })
}

/**
 * Middleware uses the response's request, whose signal aborts when the delivered body ends or the caller disconnects.
 * Middleware can still be producing its response after the page ends, for example by proxying a fetch.
 */
export function startRequest(incoming: Request, report: ReportFailure) {
  let page: ReturnType<typeof startPage> | undefined
  let noStore = false

  function requireNoStore() {
    noStore = true
  }

  /** Restore the required headers as middleware unwinds and once more at final delivery. */
  function applyCachePolicy(response: Response): Response {
    if (!noStore) return response

    try {
      setNoStore(response.headers)
    } catch {
      // A native response can have immutable headers. Reuse its stream in a writable response.
      response = copyResponse(response, (error) => report(error, { phase: 'request' }))
      setNoStore(response.headers)
    }

    return response
  }

  const responseWork = new AbortController()
  const responseSignal = AbortSignal.any([incoming.signal, responseWork.signal])

  // A hosting adapter may wrap the request. For a bodyless request its clone gives us a native Request.
  // Share an upload's stream directly: cloning it would tee it and buffer an unused branch.
  const request: Request = incoming.body
    ? new Request(incoming.url, {
        method: incoming.method,
        headers: incoming.headers,
        // Workers can expose a stream even for Content-Length: 0. Fetch forbids a body on GET and HEAD.
        body: incoming.method === 'GET' || incoming.method === 'HEAD' ? null : incoming.body,
        duplex: 'half',
        signal: responseSignal,
        referrer: incoming.referrer,
        referrerPolicy: incoming.referrerPolicy,
      })
    : withSignal(incoming.clone(), responseSignal)

  /** Keep the response's work running until its body ends. HEAD gets the status and headers without a body. */
  function deliver(response: Response): Response {
    const isHead = incoming.method === 'HEAD'

    response = applyCachePolicy(response)
    if (page?.sendsFailedBody(response)) response = replaceFailedBody(response)

    if (incoming.signal.aborted) {
      // Rendering can return a body after the caller disconnects.
      discardResponse(response, incoming.signal.reason)
      incoming.signal.throwIfAborted()
    }

    // With no body to stream, the response's work can end immediately.
    if (isHead || !response.body) {
      responseWork.abort()
      return withoutBody(response)
    }

    const body = responseBody(response.body, request.signal, responseWork, undefined, (error) => {
      if (!page?.isRenderAbort(error)) report(error, { phase: 'response' })
    })

    return new Response(body, response)
  }

  /** Both kinds of render own a request-scoped store until the body ends, including deferred queries. */
  function startPage(
    passRequest: Request,
    context: RequestContext,
    createStore: () => DocumentStore,
    componentFile?: string,
  ) {
    const rendering = startPageLifetime(passRequest, report, requireNoStore, componentFile)
    const store = createStore()
    rendering.lifetime.signal.addEventListener('abort', () => releaseQueries(store), { once: true })

    const started = {
      ...rendering,
      store,
      context,
      disconnectSignal: incoming.signal,
    }
    page = started

    return started
  }

  // A middleware response can finish while downstream work is still waiting for next(). Race waits only
  // against a client disconnect. The pass checks the response lifetime before starting any work.
  return { request, disconnectSignal: incoming.signal, report, requireNoStore, applyCachePolicy, startPage, deliver }
}

/**
 * The page's store, loaders and renderer use the page's request. Its work ends with the response, or earlier when the
 * page body ends, middleware discards the page response by canceling its body, or rendering fails. Loaders may keep
 * producing Flight data after React finishes choosing views, so selections have a separate signal that can end
 * earlier.
 */
function startPageLifetime(
  passRequest: Request,
  report: ReportFailure,
  requireNoStore: () => void,
  componentFile?: string,
) {
  const pageWork = new AbortController()
  const selectionWork = new AbortController()
  const pageSignal = AbortSignal.any([passRequest.signal, pageWork.signal])
  const selectionSignal = AbortSignal.any([pageSignal, selectionWork.signal])
  let failed = false
  let body: ReadableStream<Uint8Array> | undefined
  let read = false

  function failRender() {
    failed = true
    pageWork.abort(new Error('Document rendering failed.'))
  }

  const lifetime: RenderLifetime = {
    requireNoStore,
    report,
    failRender,
    signal: pageSignal,
    finishSelections: () => selectionWork.abort(),
    onError(error) {
      if (pageSignal.aborted) return

      report(error, componentFile ? { phase: 'render', file: componentFile } : { phase: 'render' })
      failRender()
    },
  }

  return {
    request: withSignal(passRequest, pageSignal),
    selectionSignal,
    lifetime,
    end: () => pageWork.abort(),
    isRenderAbort: (error: unknown) => failed && pageSignal.reason === error,

    /**
     * The page body owns the page's work. A page response without a body ends it now. If rendering already failed,
     * the body can't finish, so middleware sees the `failure` page instead.
     */
    respond(response: Response, failure = () => statusDocument(500)): Response {
      if (failed) {
        discardResponse(response)
        return failure()
      }

      if (!response.body) {
        pageWork.abort()
        return response
      }

      body = responseBody(response.body, pageSignal, pageWork, () => {
        read = true
      })
      return new Response(body, response)
    },

    /**
     * Whether rendering failed after the page answered and `response` sends the page body, which can't finish.
     * Middleware that wraps the body has already locked or read it. A pipe releases its lock when the body fails, so a
     * body that was read also counts as sent.
     */
    sendsFailedBody(response: Response) {
      return failed && body !== undefined && (response.body === body || body.locked || read)
    },
  }
}

export type ActiveRequest = ReturnType<typeof startRequest>

export type ActivePage = ReturnType<ActiveRequest['startPage']>
