import type { RouteProps } from '@reduxjs/waypoint'

import type { State } from './presentation-store'

import { useSelector } from 'react-redux'

import ProjectBadge from './components/ProjectBadge'

export function select(state: State) {
  return { projectId: String(state.revision) }
}

export default function SelectedBadge({ data }: RouteProps<typeof import('./selected-badge')>) {
  const revision = useSelector((state: State) => state.revision)

  return <ProjectBadge projectId={`${data.projectId}-${revision}`} />
}
