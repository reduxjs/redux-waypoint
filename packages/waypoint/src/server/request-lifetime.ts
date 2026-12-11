import type { RequestContext } from '../request-context'
import type { ReportFailure } from './error-reporting'
import type { DocumentStore } from './module-binding'

import { releaseQueries } from '../internal/query-cache'
import { bodyHeaders, setNoStore } from './response-headers'
import { statusDocument } from './status-document'

export interface RenderLifetime {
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
  void response.body?.cancel().catch(() => {})
  return new Response(null, response)
}

/**
 * Answer with a 500 page in place of a response whose body can't finish. Keep the headers middleware and routes set,
 * such as cookies, security headers and `Vary`, but not those that describe the discarded body. They chose their cache
 * policy for a successful page, so the 500 page drops that policy and is never stored.
 */
export function replaceFailedBody(response: Response) {
  void response.body?.cancel().catch(() => {})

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
 * No cache keeps the response, whatever middleware chose for the page. The page for an invalid submission has the
 * visitor's input, and a page that shows a loader's failure would keep showing it after its cause is gone.
 */
export function withoutStorage(response: Response): Response {
  const headers = new Headers(response.headers)
  setNoStore(headers)

  // The copy keeps the same body stream, so the page still recognizes its own body.
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers })
}

/**
 * Middleware uses the response's request, whose signal aborts when the delivered body ends or the caller disconnects.
 * Middleware can still be producing its response after the page ends, for example by proxying a fetch.
 */
export function startRequest(incoming: Request, report: ReportFailure) {
  let page: ReturnType<typeof startPage> | undefined

  const responseWork = new AbortController()
  const signal = AbortSignal.any([incoming.signal, responseWork.signal])

  // A hosting adapter may wrap the request. For a bodyless request its clone gives us a native Request.
  // Share an upload's stream directly: cloning it would tee it and buffer an unused branch.
  const request: Request = incoming.body
    ? new Request(incoming.url, {
        method: incoming.method,
        headers: incoming.headers,
        body: incoming.body,
        duplex: 'half',
        signal,
        referrer: incoming.referrer,
        referrerPolicy: incoming.referrerPolicy,
      })
    : withSignal(incoming.clone(), signal)

  /** Keep the response's work running until its body ends. HEAD gets the status and headers without a body. */
  function deliver(response: Response): Response {
    const isHead = incoming.method === 'HEAD'

    // Middleware may wrap the body or change its headers after next(). Enforce page protections at delivery.
    if (page?.loaderFailed || (page?.nonceDocument && (isHead || response.body))) {
      response = withoutStorage(response)
    }
    if (page?.sendsFailedBody(response)) response = replaceFailedBody(response)

    if (incoming.signal.aborted) {
      // Rendering can return a body after the caller disconnects.
      void response.body?.cancel(incoming.signal.reason).catch(() => {})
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
    request: Request,
    context: RequestContext,
    createStore: () => DocumentStore,
    componentFile?: string,
  ) {
    const rendering = startPageLifetime(request, report, componentFile)
    const store = createStore()
    rendering.lifetime.signal.addEventListener('abort', () => releaseQueries(store), { once: true })

    const started = {
      ...rendering,
      store,
      context,
      disconnectSignal: incoming.signal,
      // Page-derived cache restrictions survive middleware unwinding.
      loaderFailed: false,
      nonceDocument: false,
    }
    page = started

    return started
  }

  // A middleware response can finish while downstream work is still waiting for next(). Race waits only
  // against a client disconnect. The pass checks the response lifetime before starting any work.
  return { request, disconnectSignal: incoming.signal, report, startPage, deliver }
}

/**
 * The page's store, loaders and renderer use the page's request. Its work ends with the response, or earlier when the
 * page body ends, middleware discards the page response by canceling its body, or rendering fails. Loaders may keep
 * producing Flight data after React finishes choosing views, so selections have a separate signal that can end
 * earlier.
 */
function startPageLifetime(request: Request, report: ReportFailure, componentFile?: string) {
  const pageWork = new AbortController()
  const selectionWork = new AbortController()
  const signal = AbortSignal.any([request.signal, pageWork.signal])
  const selectionSignal = AbortSignal.any([signal, selectionWork.signal])
  let failed = false
  let body: ReadableStream<Uint8Array> | undefined
  let read = false

  function failRender() {
    failed = true
    pageWork.abort(new Error('Document rendering failed.'))
  }

  const lifetime: RenderLifetime = {
    report,
    failRender,
    signal,
    finishSelections: () => selectionWork.abort(),
    onError(error) {
      if (signal.aborted) return

      report(error, componentFile ? { phase: 'render', file: componentFile } : { phase: 'render' })
      failRender()
    },
  }

  return {
    request: withSignal(request, signal),
    selectionSignal,
    lifetime,
    end: () => pageWork.abort(),
    isRenderAbort: (error: unknown) => failed && signal.reason === error,

    /**
     * The page body owns the page's work. A page response without a body ends it now. If rendering already failed,
     * the body can't finish, so middleware sees the `failure` page instead.
     */
    respond(response: Response, failure = () => statusDocument(500)): Response {
      if (failed) {
        void response.body?.cancel().catch(() => {})
        return failure()
      }

      if (!response.body) {
        pageWork.abort()
        return response
      }

      body = responseBody(response.body, signal, pageWork, () => {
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
