import type { RouteProps } from '@reduxjs/waypoint'

import { Link, useNavigation } from '@reduxjs/waypoint'

const styles = `
  body { font-family: system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
  header { display: flex; gap: 1rem; align-items: baseline; border-bottom: 1px solid #ddd; }
  [role="status"] { color: gray; }
  [role="alert"] { color: firebrick; }
  dl { display: grid; grid-template-columns: max-content auto; gap: 0 1rem; }
  dd { margin: 0; }
`

/**
 * The dashboard layout stays mounted and interactive while a project page streams in below it. Its links work even
 * while a project's data is still on its way.
 */
export default function Dashboard({ children }: RouteProps<typeof import('./dashboard')>) {
  const navigation = useNavigation()

  return (
    <>
      <title>Projects · Redux Waypoint</title>
      <link rel="icon" href="data:," />
      <style>{styles}</style>
      <header>
        <h1>
          <Link to="/">Projects</Link>
        </h1>
        {navigation.state === 'loading' && <p role="status">Loading {navigation.destination}…</p>}
      </header>
      <main>{children}</main>
    </>
  )
}
