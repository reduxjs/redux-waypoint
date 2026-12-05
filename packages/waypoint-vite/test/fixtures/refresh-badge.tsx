import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import type { AppStore, State } from './presentation-store'

import { useRevalidate } from '@reduxjs/waypoint'
import { useLayoutEffect } from 'react'
import { useSelector } from 'react-redux'

import ProjectBadge from './components/ProjectBadge'

type Module = typeof import('./refresh-badge')

export function loader({ request, store }: LoaderArgs<Module, AppStore>) {
  const name = fetch(new URL('/projects/badge/detail', process.env.PROJECT_SERVICE_ORIGIN), {
    signal: request.signal,
  })
    .then((response) => response.text())
    .then((name) => {
      store.dispatch({ type: 'choose/' + name })
      return name
    })

  return { name }
}

export default function RefreshBadge({ data }: RouteProps<Module>) {
  const revalidate = useRevalidate()
  const projectId = useSelector((state: State) => state.field)

  // Observe every browser commit, including a transient mismatch that a later stream update could repair.
  useLayoutEffect(() => {
    console.info('Badge commit', data.name, projectId)
  }, [data.name, projectId])

  return (
    <>
      <button onClick={revalidate}>Refresh badge</button>
      <ProjectBadge projectId={projectId} />
    </>
  )
}
