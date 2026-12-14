import type { ActionCall, RouteProps } from '@reduxjs/waypoint'

import { useAction } from '@reduxjs/waypoint'
import { useRef, useState } from 'react'

type Project = typeof import('./routes/project')

declare global {
  /** Observe what submit resolves with even if navigation has removed the controls. */
  var observeActionResult: ((result: unknown) => void) | undefined
}

export function ActionControls({ actions }: Pick<RouteProps<Project>, 'actions'>) {
  const [logging, setLogging] = useState(false)
  const controller = useRef<AbortController | null>(null)

  // Let the same mounted control change actions. Each handler reads only its own field.
  const action: ActionCall<{ name: string; entry: string }, unknown> = logging ? actions.logProgress : actions.rename
  const { submit, pending, result, reset } = useAction(action)
  const other = useAction(actions.rename)
  const archive = useAction(actions.archive)

  async function save(text: string) {
    controller.current ??= new AbortController()
    const answer = await submit({ name: text, entry: text }, { signal: controller.current.signal })
    if (answer) controller.current = null
    globalThis.observeActionResult?.(answer)
  }

  return (
    <section aria-label="Action controls">
      <button onClick={() => save('Apollo')}>Save project</button>
      <button
        onClick={() => {
          void save('Orion')
          void save('Duplicate')
        }}
      >
        Save twice
      </button>
      <button onClick={() => controller.current?.abort()}>Stop waiting</button>
      <button onClick={reset}>Clear result</button>
      <button onClick={() => setLogging(!logging)}>{logging ? 'Use rename' : 'Use progress'}</button>
      <output id="action" data-pending={pending}>
        {JSON.stringify(result)}
      </output>

      <button onClick={() => other.submit({ name: '' })}>Send empty name</button>
      <output id="other" data-pending={other.pending}>
        {JSON.stringify(other.result)}
      </output>
      <button
        onClick={async () => {
          const answer = await archive.submit()
          globalThis.observeActionResult?.(answer)
        }}
      >
        Archive project
      </button>
    </section>
  )
}
