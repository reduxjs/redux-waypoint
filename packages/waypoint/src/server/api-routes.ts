import type { LoaderArgs, RequestMiddleware, UrlInputs } from '../modules/module-types'
import type { DocumentStore } from './module-binding'
import type { ActivePage } from './request-lifetime'

import { readResponseRecord } from '../modules/response'
import { createContextKey } from '../request-context'
import { readMiddleware } from './middleware'
import { waitForResponse } from './request-work'

/** Only request stores can dispatch to the current application's API routes. */
export const apiRouteRequest = createContextKey<{
  request: Request
  dispatch(request: Request): Promise<Response>
}>('API route request')

/** Only the middleware of ancestor pages is needed to serve an API route. */
export interface ApiOptions {
  modules: Readonly<Record<string, { loader: unknown; middleware?: unknown }>>
  ancestors: Readonly<Record<string, { middleware: unknown }>>
}

export type ApiLoader = (args: LoaderArgs<DocumentStore>) => unknown

export interface ApiBindings {
  loaders: ReadonlyMap<string, ApiLoader>
  middleware: ReadonlyMap<string, readonly RequestMiddleware<unknown>[]>
}

/** Bind the API exports separately so page rendering always has a default component. */
export function bindApiRoutes({ modules, ancestors }: ApiOptions): ApiBindings {
  const loaders = new Map<string, ApiLoader>()
  const middleware = new Map<string, readonly RequestMiddleware<unknown>[]>()

  for (const [file, module] of Object.entries(ancestors)) {
    middleware.set(file, readMiddleware(module.middleware, `Route module "${file}"`))
  }

  for (const [file, module] of Object.entries(modules)) {
    const label = `API route module "${file}"`
    if (typeof module.loader !== 'function') throw new TypeError(`${label} must export a loader function.`)

    loaders.set(file, module.loader as ApiLoader)
    if (Object.hasOwn(module, 'middleware')) middleware.set(file, readMiddleware(module.middleware, label))
  }

  return { loaders, middleware }
}

/** Only the top level is awaited. The platform serializes the loader's complete result. */
async function loadResponse(loader: ApiLoader, args: LoaderArgs<DocumentStore>) {
  let result: unknown
  try {
    result = await loader(args)
  } catch (error) {
    if (!(error instanceof Response)) throw error
    result = error
  }

  // Give middleware writable headers even for a native redirect. The body remains a stream.
  if (result instanceof Response) return new Response(result.body, result)

  const wrapped = readResponseRecord(result)
  return wrapped ? Response.json(wrapped.data, wrapped.init) : Response.json(result)
}

/** A streaming Response owns the same store and request signal as a loader response on a page. */
export async function runApiLoader(
  file: string,
  loader: ApiLoader,
  inputs: UrlInputs,
  work: ActivePage,
  failure: () => Response,
) {
  const { request, store, context } = work

  try {
    const response = loadResponse(loader, { ...inputs, request, store, context })
    return work.respond(await waitForResponse(response, request.signal))
  } catch (error) {
    work.disconnectSignal.throwIfAborted()
    if (!request.signal.aborted) work.lifetime.report(error, { phase: 'loader', file })
    work.end()
    return failure()
  }
}
