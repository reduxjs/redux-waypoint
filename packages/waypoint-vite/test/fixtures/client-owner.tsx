import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { Link, useNavigate } from '@reduxjs/waypoint'

import { readDetail } from './linked-reads.server'

type Module = typeof import('./client-owner')

export function loader({ params, request }: LoaderArgs<Module>) {
  if (!params.id) throw new Error('Expected an owner ID')
  return { detail: readDetail(params.id, request.signal) }
}

/** Its relative links start at this route wherever the view shows, including in place of a failed child. */
export function ErrorBoundary() {
  const navigate = useNavigate()

  return (
    <section id="owner-error">
      <p>Owner unavailable</p>
      <Link to="help">Owner help</Link>
      <button onClick={() => navigate('help')}>Open owner help</button>
    </section>
  )
}

export default function Owner({ data, children }: RouteProps<Module>) {
  return (
    <section id="owner">
      <p>{data.detail}</p>
      <Link to="child">Owner child</Link>
      {children}
    </section>
  )
}
