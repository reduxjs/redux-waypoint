import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { Link, useNavigation, useRevalidate } from '@reduxjs/waypoint'

import { useGetProjectSummaryQuery } from '../projects-api'
import { configureService } from '../projects.server'

type Module = typeof import('./root')

// The root loader starts first, so every later loader queries the configured service.
export function loader({ store }: LoaderArgs<Module, AppStore>) {
  configureService(store)

  return {}
}

/** Only the browser loads this summary. The layout keeps its hook mounted across navigation and refreshes. */
function PinnedSummary() {
  const { data, isError, isFetching, refetch } = useGetProjectSummaryQuery('gamma')
  const status = data ? `${data.openTasks} open tasks` : isError ? 'unavailable' : 'loading'

  return (
    <aside aria-label="Pinned summary">
      <p id="pinned-summary">
        Gamma: {status}
        {data && isFetching && ' (refreshing)'}
      </p>
      <button onClick={refetch}>Reload pinned</button>
    </aside>
  )
}

export default function Root({ children }: RouteProps<Module>) {
  const revalidate = useRevalidate()
  const navigation = useNavigation()
  const refreshing = navigation.state === 'loading' && navigation.action === 'revalidate'

  return (
    <main>
      <title>Waypoint projects</title>
      <link rel="icon" href="data:," />
      <h1>Projects</h1>
      <nav aria-label="Projects">
        <Link to="/projects/alpha">Alpha</Link>
        {' · '}
        <Link to="/projects/beta">Beta</Link>
        {' · '}
        <Link to="/projects/gamma">Gamma</Link>
        {' · '}
        <Link to="/notes/alpha">Project notes</Link>
        {' · '}
        <Link to="/note/beta">Latest note</Link>
        {' · '}
        <Link to="/projects/alpha/summary">Project summary</Link>
        {' · '}
        <Link to="/projects/alpha/members">Project members</Link>
        {' · '}
        <Link to="/projects/alpha/activity">Project activity</Link>
        {' · '}
        <Link to="/sign-in">Sign in</Link>
      </nav>
      <button onClick={revalidate}>{refreshing ? 'Refreshing page…' : 'Refresh page'}</button>
      <PinnedSummary />
      {children}
    </main>
  )
}
