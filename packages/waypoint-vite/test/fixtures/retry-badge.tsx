import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import type { AppStore, State } from './presentation-store'

import { Suspense, use } from 'react'
import { useSelector } from 'react-redux'

import ProjectBadge from './components/ProjectBadge'

type Module = typeof import('./retry-badge')

export function loader({ request, store }: LoaderArgs<Module, AppStore>) {
  const ready = fetch(new URL('/projects/parent/detail', process.env.PROJECT_SERVICE_ORIGIN), {
    signal: request.signal,
  }).then(async (response) => {
    await response.text()
    store.dispatch({ type: 'revised' })
  })

  return { deferred: { ready } }
}

function BadgeAfterRetry({ ready }: { ready: Promise<void> }) {
  use(ready)
  const revision = useSelector((state: State) => state.revision)

  return <ProjectBadge projectId={String(revision)} />
}

export default function RetryBadge({ data }: RouteProps<Module>) {
  return (
    <Suspense fallback={<ProjectBadge projectId="waiting" />}>
      <BadgeAfterRetry ready={data.deferred.ready} />
    </Suspense>
  )
}
