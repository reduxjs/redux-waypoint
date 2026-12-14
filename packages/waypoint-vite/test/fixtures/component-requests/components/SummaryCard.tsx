import type { ComponentLoaderArgs, ComponentProps } from '@reduxjs/waypoint'

import type { AppStore } from '../../query-store'

import ProjectSummary from './ProjectSummary'

type Module = typeof import('./SummaryCard')
type Inputs = { projectId: string }

// No page renders this card. Only the browser asks for it, so a refresh names it.
export function loader(_args: ComponentLoaderArgs<Inputs, AppStore>) {
  return {}
}

export default function SummaryCard({ projectId }: ComponentProps<Module, Inputs>) {
  return (
    <section>
      <ProjectSummary projectId={projectId} />
    </section>
  )
}
