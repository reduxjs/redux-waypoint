import type { RouteProps } from '@reduxjs/waypoint'

import { Link, response } from '@reduxjs/waypoint'

/** The `[...]` directory catches paths that no more specific route matches. This page chooses the 404 status. */
export function loader() {
  return response({}, { status: 404 })
}

export default function NotFound({ params }: RouteProps<typeof import('./index')>) {
  return (
    <>
      <h1>Page not found</h1>
      <p>
        There's no page at <code>/{params['*']}</code>.
      </p>
      <Link to="/books">Browse the catalog</Link>
    </>
  )
}
