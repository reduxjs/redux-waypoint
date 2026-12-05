import type { RouteProps } from '@reduxjs/waypoint'

import { Link, useNavigation, useRevalidate } from '@reduxjs/waypoint'

export default function Root({ children }: RouteProps<typeof import('./root')>) {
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
      </nav>
      <button onClick={revalidate}>{refreshing ? 'Refreshing page…' : 'Refresh page'}</button>
      {children}
    </main>
  )
}
