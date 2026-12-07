import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

const styles = `
  body { font-family: system-ui, sans-serif; max-width: 36rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
  nav { display: flex; gap: 1rem; }
  ul { padding-left: 1.25rem; }
  .done { text-decoration: line-through; color: gray; }
  [role="alert"] { color: firebrick; }
`

/** The root layout wraps every page and stays mounted while visitors move between them. */
export default function Root({ children }: RouteProps<typeof import('./root')>) {
  return (
    <>
      <title>Projects · Redux Waypoint</title>
      <link rel="icon" href="data:," />
      <style>{styles}</style>
      <header>
        <h1>
          <Link to="/">Projects</Link>
        </h1>
      </header>
      <main>{children}</main>
    </>
  )
}
