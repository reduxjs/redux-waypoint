import type { LoaderArgs, RequestMiddleware, RouteProps } from '@reduxjs/waypoint'

import { response } from '@reduxjs/waypoint'

type Module = typeof import('./report')

/** The third quarter's report is public, so browsers and CDNs may keep its page in each language. */
const publishReport: RequestMiddleware<Module> = async ({ params }, next) => {
  const page = await next()
  if (params.id !== 'q3') return

  page.headers.set('Cache-Control', 'public, max-age=600')
  page.headers.set('CDN-Cache-Control', 'max-age=3600')
  page.headers.append('Vary', 'Accept-Language')
}

export const middleware: RequestMiddleware<Module>[] = [publishReport]

export async function loader({ params, request }: LoaderArgs<Module>) {
  if (params.id === 'moved') return Response.redirect(new URL('/reports/q3', request.url), 302)
  if (params.id === 'gone') throw new Response('This report was deleted.', { status: 410 })
  if (params.id === 'broken') throw new globalThis.Error('The report service is unavailable.')
  if (params.id !== 'q3') return response({ report: null }, { status: 404 })

  return response({ report: { id: params.id, title: 'Third quarter' } }, { status: 202 })
}

export function Error() {
  return <p>This report can’t be shown right now.</p>
}

export default function Report({ data }: RouteProps<Module>) {
  if (!data.report) return <p>There’s no report with that ID.</p>

  return <h1>{data.report.title}</h1>
}
