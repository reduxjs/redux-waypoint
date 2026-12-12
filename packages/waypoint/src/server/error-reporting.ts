import type { FailureContext, RequestErrorReporter } from '../modules/module-types'

export type ReportFailure = (error: unknown, context: FailureContext) => void

/** Keep the default server diagnostics useful without logging request headers or body. */
export const logFailure: ReportFailure = (error, { phase, file }) => {
  if (file && (phase === 'loader' || phase === 'selection')) console.error(`Module "${file}" failed.`, error)
  else if (file && phase === 'component') console.error(`Component "${file}" failed.`, error)
  else if (file && phase === 'render' && process.env.NODE_ENV !== 'production')
    console.error(`Rendering "${file}" failed.`, error)
  else console.error(error)
}

export function requestReporter(request: Request, reporter?: RequestErrorReporter): ReportFailure {
  if (!reporter) return logFailure
  return (error, context) => {
    function fallback(cause: unknown) {
      logFailure(error, context)
      console.error('Application reportError failed.', cause)
    }

    try {
      const result = reporter(error, { ...context, request })
      if (result) void Promise.resolve(result).catch(fallback)
    } catch (cause) {
      fallback(cause)
    }
  }
}
