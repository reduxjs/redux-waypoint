import type { LoaderArgs, RequestMiddleware, RouteProps } from '@reduxjs/waypoint'

import { response } from '@reduxjs/waypoint'

type Module = typeof import('./report')

const titles = new Map([
  ['q3', 'Third quarter'],
  ['annual', 'Annual report'],
])

/** Published reports are public, so browsers and CDNs may keep their pages in each language. */
const publishReport: RequestMiddleware<Module> = async ({ params }, next) => {
  const page = await next()
  if (!titles.has(params.id)) return

  page.headers.set('Cache-Control', 'public, max-age=600')
  page.headers.set('CDN-Cache-Control', 'max-age=3600')
  page.headers.append('Vary', 'Accept-Language')
}

/** Pass each chunk on. The generator starts reading the body only once the response it sends is read. */
async function* relay(body: ReadableStream<Uint8Array>) {
  yield* body
}

/** The annual report's page passes through a generator, as it might for middleware that rewrites or measures it. */
const relayAnnualReport: RequestMiddleware<Module> = async ({ params }, next) => {
  const page = await next()
  if (params.id !== 'annual' || !page.body) return

  return new Response(ReadableStream.from(relay(page.body)), page)
}

export const middleware: RequestMiddleware<Module>[] = [publishReport, relayAnnualReport]

export async function loader({ params, request }: LoaderArgs<Module>) {
  if (params.id === 'moved') return Response.redirect(new URL('/reports/q3', request.url), 302)
  if (params.id === 'gone') throw new Response('This report was deleted.', { status: 410 })
  if (params.id === 'broken') throw new globalThis.Error('The report service is unavailable.')
  const title = titles.get(params.id)
  if (!title) return response({ report: null }, { status: 404 })

  return response({ report: { id: params.id, title } }, { status: 202 })
}

export function Error() {
  return <p>This report can’t be shown right now.</p>
}

export default function Report({ data }: RouteProps<Module>) {
  if (!data.report) return <p>There’s no report with that ID.</p>

  return <h1>{data.report.title}</h1>
}
