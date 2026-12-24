/** Remove inherited npm settings in any casing before starting a fresh invocation on Windows or Unix. */
export const environment = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^npm_/i.test(key)))
