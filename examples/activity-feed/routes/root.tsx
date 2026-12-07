import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

const styles = `
  body { font-family: system-ui, sans-serif; max-width: 36rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.5; }
  ol { padding-left: 1.25rem; }
  li { padding: 0.25rem 0; }
  [role="alert"] { color: firebrick; }
`

export default function Root({ children }: RouteProps<typeof import('./root')>) {
  return (
    <>
      <title>Activity · Redux Waypoint</title>
      <link rel="icon" href="data:," />
      <style>{styles}</style>
      <header>
        <h1>
          <Link to="/">Project activity</Link>
        </h1>
      </header>
      <main>{children}</main>
    </>
  )
}
