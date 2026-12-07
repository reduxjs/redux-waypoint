import type { RouteProps } from '@reduxjs/waypoint'

import { Link, useNavigation } from '@reduxjs/waypoint'

const styles = `
  body { font-family: system-ui, sans-serif; max-width: 36rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
  ul { padding: 0; list-style: none; }
  li { display: flex; gap: 0.5rem; align-items: center; padding: 0.25rem 0; }
  .done { text-decoration: line-through; color: gray; }
  [role="alert"] { color: firebrick; }
`

/** The root layout wraps every page and stays mounted while visitors move between them. */
export default function Root({ children }: RouteProps<typeof import('./root')>) {
  // While the next page loads, the current one stays on screen. useNavigation says where the visitor is going.
  const navigation = useNavigation()

  return (
    <>
      <title>Todos · Redux Waypoint</title>
      <link rel="icon" href="data:," />
      <style>{styles}</style>
      <header>
        <h1>
          <Link to="/">Todos</Link>
        </h1>
        {navigation.state === 'loading' && <p role="status">Loading {navigation.destination}…</p>}
      </header>
      <main>{children}</main>
    </>
  )
}
