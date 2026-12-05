import type { RequestMiddleware, RouteProps } from '@reduxjs/waypoint'

import ViewerBadge from './components/ViewerBadge'
import { serviceToken, viewer } from './keys'

type Module = typeof import('./guarded')

/** Send anonymous visitors to sign in. Then ask the project service whether the viewer may open this project. */
const requireAccess: RequestMiddleware<Module> = async ({ request, params, context }) => {
  if (!context.get(viewer)) return Response.redirect(new URL('/sign-in', request.url), 303)

  const access = await fetch(new URL(`/access/${params.id}`, request.url), {
    headers: { authorization: `Bearer ${context.get(serviceToken)}` },
    signal: request.signal,
  })

  if (!access.ok) return new Response('Forbidden', { status: 403 })
}

export const middleware: RequestMiddleware<Module>[] = [requireAccess]

export default function Project({ params }: RouteProps<Module>) {
  return (
    <main>
      <h1>{`Project ${params.id}`}</h1>
      <ViewerBadge />
    </main>
  )
}
