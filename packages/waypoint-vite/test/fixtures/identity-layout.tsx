import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'
import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'

type Module = typeof import('./identity-layout')

export function loader() {
  return { app: 'Identity' }
}

export default function IdentityLayout({ data, children }: RouteProps<Module>) {
  const dispatch = useDispatch()
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => setHydrated(true), [])

  return (
    <main data-hydrated={hydrated}>
      <link rel="icon" href="data:," />
      <p id="app">{data.app}</p>
      <nav>
        <Link to="/">Home</Link>
        <Link to="/teams/:team/members/:member" params={{ team: 'red', member: 'ada' }} search={{ tab: 'roster' }}>
          Ada
        </Link>
        <Link to="/teams/:team/vault/:vault" params={{ team: 'red', vault: 'v1' }} search={{ tab: 'keys' }}>
          Vault
        </Link>
        <Link to="/teams/:team/vault/:vault/reader" params={{ team: 'red', vault: 'v1' }}>
          Vault reader
        </Link>
        <Link to="/teams/:team/missing-view" params={{ team: 'red' }}>
          Missing view
        </Link>
        <Link to="/groups/:group/view" params={{ group: 'g' }}>
          Ambiguous view
        </Link>
      </nav>
      <button onClick={() => dispatch({ type: 'revised' })}>Revise title</button>
      {children}
    </main>
  )
}
