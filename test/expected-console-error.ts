import { expect, onTestFinished, vi } from 'vitest'

export function expectConsoleError(...expected: unknown[]): void {
  expectMatchingConsoleError(
    (...args) => args.length === expected.length && args.every((arg, index) => Object.is(arg, expected[index])),
  )
}

/** Consume the expected calls from the current test and forward any other errors. */
export function expectMatchingConsoleError(matches: (...args: unknown[]) => boolean, count = 1): void {
  const original = console.error.bind(console)
  let matched = 0

  const spy = vi.spyOn(console, 'error').mockImplementation((...args) => {
    if (matches(...args)) {
      matched++
      if (matched <= count) return
    }

    original(...args)
  })

  onTestFinished(() => {
    spy.mockRestore()
    expect(matched, 'Number of console.error calls with the registered diagnostic').toBe(count)
  })
}
