import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'

import type { AppStore } from '../../query-store'

import ProjectSummary from './ProjectSummary'

type Module = typeof import('./SummaryCard')
type Inputs = { projectId: string }

export { callableSummaryProps as props } from './summary.schema'

// No page renders this card. Only the browser asks for it, so a refresh names it.
export function loader(_args: LoaderArgs<Module, AppStore, Inputs>) {
  return {}
}

export default function SummaryCard({ projectId }: ComponentProps<Module, Inputs>) {
  return (
    <section>
      <ProjectSummary projectId={projectId} />
    </section>
  )
}
