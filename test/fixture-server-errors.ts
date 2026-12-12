import { isDeepStrictEqual } from 'node:util'

export type ExpectedServerError = string | readonly [diagnostic: string, cause: string | { status: number }]

export const expectedErrorsKey = 'WAYPOINT_TEST_EXPECTED_SERVER_ERRORS'

/** Declare the specific errors a fixture intentionally produces in its server process. */
export function withExpectedServerErrors(
  environment: NodeJS.ProcessEnv,
  expectedErrors: readonly ExpectedServerError[],
): NodeJS.ProcessEnv {
  return expectedErrors.length === 0
    ? environment
    : { ...environment, [expectedErrorsKey]: JSON.stringify(expectedErrors) }
}

const encodedErrors = process.env[expectedErrorsKey]
if (encodedErrors) {
  const expectedErrors: ExpectedServerError[] = JSON.parse(encodedErrors)
  const original = console.error

  // Match complete console calls so stack traces need no parsing and every other diagnostic still prints.
  console.error = (...args: unknown[]) => {
    const expected = expectedErrors.some((entry) => {
      if (typeof entry === 'string') {
        const [error] = args
        return args.length === 1 && (error instanceof Error ? error.message : error) === entry
      }

      const [diagnostic, cause] = entry
      if (args.length !== 2 || args[0] !== diagnostic) return false

      return typeof cause === 'string'
        ? args[1] instanceof Error && args[1].message === cause
        : isDeepStrictEqual(args[1], cause)
    })

    if (!expected) original.apply(console, args)
  }
}
