import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { response } from '@reduxjs/waypoint'

import { readProjectText } from '../projects.server'
import { findReport } from '../reports.server'

type Module = typeof import('./report')

export const loaderResponse = 'blocking'

/**
 * A missing report renders in the layout with a 404. A moved one redirects, and a deleted one answers with a Response
 * of its own. The slow report waits for the project service, which a test can hold.
 */
export async function loader({ params, request }: LoaderArgs<Module>) {
  const id = params.id ?? ''

  if (id === 'moved') return Response.redirect(new URL('/reports/q3', request.url), 303)
  if (id === 'gone') throw new Response('This report was deleted.', { status: 410 })
  if (id === 'slow') await readProjectText('slow', 'detail', request)

  const report = findReport(id)
  if (!report) return response({ report: null }, { status: 404 })

  return { report }
}

export default function Report({ data, params }: RouteProps<Module>) {
  return <h1>{data.report ? data.report.title : `No report named ${params.id}`}</h1>
}
