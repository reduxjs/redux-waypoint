import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { response } from '@reduxjs/waypoint'

import { readProjectText } from '../projects.server'
import { findReport } from '../reports.server'

type Module = typeof import('./report')

/**
 * A missing report renders in the layout with a 404. A moved one redirects, and a deleted one answers with a Response
 * of its own. The slow and archived reports wait for the project service, which a test can hold. Only then does the
 * archived report choose its 410 and a cookie.
 */
export async function loader({ params, request }: LoaderArgs<Module>) {
  const id = params.id ?? ''

  if (id === 'moved') return Response.redirect(new URL('/reports/q3', request.url), 303)
  if (id === 'gone') throw new Response('This report was deleted.', { status: 410 })
  if (id === 'slow' || id === 'archived') await readProjectText(id, 'detail', request)

  const report = findReport(id)
  if (!report) return response({ report: null }, { status: 404 })
  if (id === 'archived') {
    return response(
      { report },
      { status: 410, headers: { 'Set-Cookie': 'report-archived=seen; SameSite=Lax; Path=/' } },
    )
  }

  return { report }
}

export default function Report({ data, params }: RouteProps<Module>) {
  return <h1>{data.report ? data.report.title : `No report named ${params.id}`}</h1>
}
