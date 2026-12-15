import type { ActionResult } from '../modules/module-types'
import type { RouteActionCall } from './form'

import { useCallback, useMemo, useRef } from 'react'

import { useCurrentVisit } from './use-navigation'

/** A rejected call gives the caller no usable answer. The mutation may still have run. */
export type SubmissionResult<Data> = ActionResult<Data> | { readonly status: 'unanswered' }

/**
 * A refresh can replace the callable without changing its registered identity. Switching actions or visits creates
 * a new owner, so even switching back cannot revive an earlier answer or a call that's still in flight.
 */
export function useSubmissionOwner(identity: string | RouteActionCall) {
  const visit = useCurrentVisit()

  return useMemo(() => ({ identity, visit }), [identity, visit])
}

/**
 * Admit one call at a time, even when two handlers run before React renders the pending state.
 * The callable owns the whole wait, including any refresh. React owns the pending UI for a Form.
 */
export function useSubmission(setPending?: (pending: boolean) => void) {
  const submitting = useRef(false)

  return useCallback(
    async function run<Data>(call: () => Promise<ActionResult<Data>>): Promise<SubmissionResult<Data> | undefined> {
      if (submitting.current) return
      submitting.current = true
      setPending?.(true)

      try {
        return await call()
      } catch {
        return { status: 'unanswered' }
      } finally {
        submitting.current = false
        setPending?.(false)
      }
    },
    [setPending],
  )
}
