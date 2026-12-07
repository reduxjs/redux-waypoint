import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

const styles = `
  body { font-family: system-ui, sans-serif; max-width: 36rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
  ul { padding: 0; list-style: none; }
  li { padding: 0.25rem 0; }
  label { display: block; margin-top: 0.75rem; font-weight: 600; }
  input { display: block; width: 100%; box-sizing: border-box; padding: 0.25rem; font: inherit; }
  input[aria-invalid="true"] { border-color: firebrick; }
  button { margin-top: 1rem; }
  [role="alert"] { color: firebrick; margin: 0.25rem 0 0; }
  [role="status"] { color: seagreen; }
`

/** The root layout wraps every page and stays mounted while visitors move between them. */
export default function Root({ children }: RouteProps<typeof import('./root')>) {
  return (
    <>
      <title>Contacts · Redux Waypoint</title>
      <link rel="icon" href="data:," />
      <style>{styles}</style>
      <header>
        <h1>
          <Link to="/">Contacts</Link>
        </h1>
      </header>
      <main>{children}</main>
    </>
  )
}
