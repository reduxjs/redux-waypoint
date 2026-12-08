import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { Link, response } from '@reduxjs/waypoint'

import { reportSessionToken } from '../reports.server'
import { readCookie } from '../session'

type Module = typeof import('./reports')

/** Renew the HttpOnly report session and count the visits, on documents, navigations and refreshes alike. */
export function loader({ request }: LoaderArgs<Module>) {
  const visits = Number(readCookie(request, 'report-visits') ?? '0') + 1

  return response(
    { visits },
    {
      headers: [
        ['Set-Cookie', `report-session=${reportSessionToken}; HttpOnly; SameSite=Lax; Path=/`],
        ['Set-Cookie', `report-visits=${visits}; SameSite=Lax; Path=/`],
      ],
    },
  )
}

export default function Reports({ data, children }: RouteProps<Module>) {
  return (
    <section>
      <p id="report-visits">Report visits: {data.visits}</p>
      <nav>
        <Link to="/reports/:id" params={{ id: 'q3' }}>
          Third quarter
        </Link>
        <Link to="/reports/:id" params={{ id: 'missing' }}>
          Missing report
        </Link>
        <Link to="/reports/:id" params={{ id: 'moved' }}>
          Moved report
        </Link>
        <Link to="/reports/:id" params={{ id: 'gone' }}>
          Deleted report
        </Link>
        <Link to="/reports/:id" params={{ id: 'slow' }}>
          Slow report
        </Link>
        <Link to="/reports/:id" params={{ id: 'archived' }}>
          Archived report
        </Link>
      </nav>
      {children}
    </section>
  )
}
