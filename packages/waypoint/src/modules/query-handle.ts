/** Public controls on the promise returned by dispatching a query, infinite query or mutation. */
export type QueryHandle = PromiseLike<unknown> & {
  requestId: string
  unwrap(): Promise<unknown>
} & ({ refetch(): unknown } | { reset(): void })

/** The caller has already observed the field's then method, which a foreign thenable may expose through a getter. */
export function hasQueryHandleControls(value: unknown) {
  return (
    value !== null &&
    typeof value === 'object' &&
    'requestId' in value &&
    typeof value.requestId === 'string' &&
    'unwrap' in value &&
    typeof value.unwrap === 'function' &&
    (('refetch' in value && typeof value.refetch === 'function') ||
      ('reset' in value && typeof value.reset === 'function'))
  )
}

export const queryHandleIssue =
  'An RTK Query initiate() handle cannot be a loader field. Await request.unwrap() for data or return request.then(() => {}) to defer work.'
