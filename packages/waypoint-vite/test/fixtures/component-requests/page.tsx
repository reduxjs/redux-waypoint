import type { LoaderArgs } from '@reduxjs/waypoint'

import type { AppStore } from '../query-store'

import { projectsApi } from '../query-store'
import ProjectSummary from './components/ProjectSummary'
import SummaryHeading from './components/SummaryHeading'
import VisitCount from './components/VisitCount'

type Module = typeof import('./page')

// A component request runs no route loader, so its response has neither this visit nor this summary.
export function loader({ store }: LoaderArgs<Module, AppStore>) {
  store.dispatch({ type: 'visited' })
  store.dispatch(projectsApi.endpoints.getSummary.initiate('alpha'))

  return {}
}

export default function Page() {
  return (
    <main>
      <SummaryHeading />
      <ProjectSummary projectId="alpha" />
      <VisitCount />
    </main>
  )
}
