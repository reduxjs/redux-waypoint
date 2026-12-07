import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { useNavigation, useRevalidate } from '@reduxjs/waypoint'
import { useEffect, useState } from 'react'

import { useGetProjectSummaryQuery } from '../projects-api'
import { configureService } from '../projects.server'

type Module = typeof import('./root')

// The root loader starts first, so the browser's queries can read the service origin from state.
export function loader({ store }: LoaderArgs<Module, AppStore>) {
  configureService(store)

  return {}
}

/** Only the browser loads this summary. The layout keeps its hook mounted across navigations and refreshes. */
function PinnedSummary() {
  const { data, isError, isFetching, refetch } = useGetProjectSummaryQuery('pinned')
  const status = data ? `${data.openTasks} open tasks` : isError ? 'unavailable' : 'loading'

  return (
    <aside aria-label="Pinned summary">
      <p id="pinned-summary">
        Pinned: {status}
        {data && isFetching && ' (refreshing)'}
      </p>
      <button onClick={refetch}>Reload pinned</button>
    </aside>
  )
}

function RefreshButton() {
  const revalidate = useRevalidate()
  const navigation = useNavigation()
  const refreshing = navigation.state === 'loading' && navigation.action === 'revalidate'

  return <button onClick={revalidate}>{refreshing ? 'Refreshing page…' : 'Refresh page'}</button>
}

/** The layout marks the page once React has hydrated it, so a test knows its buttons and forms are live. */
export default function Root({ children }: RouteProps<Module>) {
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => setHydrated(true), [])

  return (
    <main data-hydrated={hydrated}>
      <link rel="icon" href="data:," />
      <RefreshButton />
      <PinnedSummary />
      {children}
    </main>
  )
}
