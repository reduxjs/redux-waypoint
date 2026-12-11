/**
 * A visit can show mutations whose answers arrived before it started. Its checkpoint limits which
 * action calls it can settle. Later answers wait for another visit or a new document.
 */
export function createActionLedger(refreshIfIdle: () => void) {
  let latestAnswer = 0
  const waiting = new Map<number, () => void>()
  let refreshScheduled = false

  /** Share one check on the next task so native fragment navigation can finish before the controller reads the URL. */
  function scheduleRefresh() {
    if (refreshScheduled || waiting.size === 0) return

    refreshScheduled = true
    setTimeout(() => {
      refreshScheduled = false
      if (waiting.size > 0) refreshIfIdle()
    })
  }

  function recordAnswer() {
    const answer = ++latestAnswer
    const settled = new Promise<void>((resolve) => waiting.set(answer, resolve))
    scheduleRefresh()

    return settled
  }

  /** A failed refresh also settles its checkpoint so the same answers do not keep retrying it. */
  function settleThrough(checkpoint: number) {
    for (const [answer, resolve] of waiting) {
      if (answer > checkpoint) break

      waiting.delete(answer)
      resolve()
    }
  }

  return {
    get checkpoint() {
      return latestAnswer
    },
    recordAnswer,
    scheduleRefresh,
    settleThrough,
    settleAll() {
      settleThrough(latestAnswer)
    },
  }
}
