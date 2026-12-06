import type { LoaderArgs, RequestMiddleware, RouteProps } from '@reduxjs/waypoint'

import { createContextKey } from '@reduxjs/waypoint'

type Module = typeof import('./guarded')

const viewer = createContextKey<string>('viewer')

// Client builds must not contain the marker.
const requireViewer: RequestMiddleware<Module> = ({ request, context }) => {
  const name = request.headers.get('x-packed-viewer')
  if (!name) return new Response('packed-middleware-only', { status: 401 })

  context.set(viewer, name)
}

export const middleware: RequestMiddleware<Module>[] = [requireViewer]

export function loader({ context }: LoaderArgs<Module>) {
  return { viewer: context.get(viewer) }
}

export default function Guarded({ data }: RouteProps<Module>) {
  return <p>{`Signed in as ${data.viewer}`}</p>
}
