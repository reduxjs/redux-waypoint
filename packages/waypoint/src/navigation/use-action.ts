import type { ActionResult } from '../modules/module-types'
import type { SubmissionResult } from './submission'

import { useCallback, useMemo, useState } from 'react'

import { actionIdentityFor } from './form'
import { useSubmission } from './submission'
import { useCurrentVisit } from './use-navigation'

type ActionState<Args extends unknown[], Data> = {
  /** Resolves with the answer, or undefined if this hook already has a pending submission. */
  submit: (...args: Args) => Promise<SubmissionResult<Data> | undefined>
  /** Includes any time the action spends waiting for the page to refresh. */
  pending: boolean
  /** The latest completed submission for this action and page visit, initially null. */
  result: SubmissionResult<Data> | null
  /** Clear the displayed result. A pending submission continues and can still display its answer. */
  reset: () => void
}

/**
 * Submit a callable action from an event handler. Each hook tracks one submission at a time and keeps its previous
 * result while waiting. A rejected call, including an abort before the answer arrives, resolves as `unanswered`.
 * The server may already have run the action. Waypoint never retries it.
 *
 * @example
 * const { submit, pending, result } = useAction(actions.add)
 * return <button disabled={pending} onClick={() => submit(1)}>{pending ? 'Adding…' : 'Add to cart'}</button>
 */
export function useAction<Args extends unknown[], Data>(
  action: (...args: Args) => Promise<ActionResult<Data>>,
): ActionState<Args, Data> {
  const [pending, setPending] = useState(false)
  const run = useSubmission(setPending)

  // Switching away and back must not revive an earlier answer, even if the call finishes after the switch.
  const identity = actionIdentityFor(action)
  const visit = useCurrentVisit()
  const owner = useMemo(() => ({ identity, visit }), [identity, visit])
  const [answer, setAnswer] = useState<{ owner: typeof owner; result: SubmissionResult<Data> } | null>(null)

  const submit = useCallback(
    async (...args: Args) => {
      const result = await run(() => action(...args))
      if (result) setAnswer({ owner, result })

      return result
    },
    [action, owner, run],
  )

  const reset = useCallback(() => setAnswer(null), [])
  const result = answer?.owner === owner ? answer.result : null

  return { submit, pending, result, reset }
}
