import { expectMatchingConsoleError } from '../../../test/expected-console-error'

/** Match the built server's exact diagnostic, including any route or component label. */
export function expectServerError(message: string, label?: string, count = 1): void {
  expectMatchingConsoleError((...args) => {
    const expectedArgs = label === undefined ? 1 : 2
    if (args.length !== expectedArgs) return false
    if (label !== undefined && args[0] !== label) return false

    const error = args.at(-1)
    return error instanceof Error && error.message === message
  }, count)
}
