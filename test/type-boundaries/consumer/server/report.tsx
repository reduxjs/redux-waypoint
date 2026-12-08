import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { response } from '@reduxjs/waypoint'

type Module = typeof import('./report')

// The response waits for this loader, so it can choose the page's status and headers or answer with its own Response.
export const loaderResponse = 'blocking'

// Node's types give a returned native Response a type that a declaration can't name, so this loader throws them.
export function loader({ request }: LoaderArgs<Module>) {
  const id = new URL(request.url).searchParams.get('id')
  if (id === 'gone') throw new Response('Gone', { status: 410 })
  if (!id) throw Response.redirect(new URL('/reports?id=q3', request.url), 303)
  if (id !== 'q3') return response({ title: null }, { status: 404, headers: [['Set-Cookie', 'seen=1; HttpOnly']] })

  return { title: 'Third quarter' }
}

export default function Report({ data }: RouteProps<Module>) {
  return <h1>{data.title ?? 'No such report'}</h1>
}
