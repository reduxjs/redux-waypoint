import type { LoaderArgs } from '@reduxjs/waypoint'

import type { AppStore } from './presentation-store'

import RevisionNote from './components/RevisionNote'

type Module = typeof import('./revision.server')

export async function loader({ params, request, store }: LoaderArgs<Module, AppStore>) {
  await fetch(new URL('/revise', request.url), { signal: request.signal })
  store.dispatch({ type: 'revised' })

  if (params.mode === 'failed') throw new globalThis.Error('private revision failure')

  return {}
}

export function Pending() {
  return <p>Waiting for the server revision</p>
}

export function Error() {
  return <p>Revision unavailable</p>
}

export default function Revision() {
  return <RevisionNote />
}
