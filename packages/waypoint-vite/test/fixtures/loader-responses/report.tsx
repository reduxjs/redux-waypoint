import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { response } from '@reduxjs/waypoint'

type Module = typeof import('./report')

export const loaderResponse = 'blocking'

export async function loader({ params, request }: LoaderArgs<Module>) {
  if (params.id === 'moved') return Response.redirect(new URL('/reports/q3', request.url), 302)
  if (params.id === 'gone') throw new Response('This report was deleted.', { status: 410 })
  if (params.id !== 'q3') return response({ report: null }, { status: 404 })

  return response({ report: { id: params.id, title: 'Third quarter' } }, { status: 202 })
}

export default function Report({ data }: RouteProps<Module>) {
  if (!data.report) return <p>There’s no report with that ID.</p>

  return <h1>{data.report.title}</h1>
}
