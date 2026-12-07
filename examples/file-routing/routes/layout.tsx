import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

const styles = `
  body { font-family: system-ui, sans-serif; max-width: 40rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
  nav { display: flex; gap: 1rem; }
  header nav { border-bottom: 1px solid #ddd; padding-bottom: 0.5rem; }
  ul { padding-left: 1.25rem; }
`

/** `routes/layout.tsx` is the root layout. It wraps every page and stays mounted while visitors move between them. */
export default function Layout({ children }: RouteProps<typeof import('./layout')>) {
  return (
    <>
      <title>Books · Redux Waypoint</title>
      <link rel="icon" href="data:," />
      <style>{styles}</style>
      <header>
        <nav aria-label="Site">
          <Link to="/">Home</Link>
          <Link to="/books">Catalog</Link>
        </nav>
      </header>
      <main>{children}</main>
    </>
  )
}
