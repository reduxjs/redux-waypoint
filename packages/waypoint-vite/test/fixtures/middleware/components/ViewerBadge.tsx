import type { ComponentLoaderArgs, ComponentProps, SelectArgs } from '@reduxjs/waypoint'

import { serviceToken } from '../keys'

type Module = typeof import('./ViewerBadge')

/** Request the viewer's badge with their credential. The loader returns the badge, never the credential. */
export function loader({ request, context }: ComponentLoaderArgs<{}>) {
  if (new URL(request.url).searchParams.has('failBadge')) throw new Error('private badge failure')
  const badge = fetch(new URL('/badge', request.url), {
    headers: { authorization: `Bearer ${context.get(serviceToken)}` },
    signal: request.signal,
  }).then((response) => response.text())

  return { badge }
}

// The component suspends until the project service answers.
export function select(_state: unknown, { loaderData, read }: SelectArgs<Module, {}>) {
  return { badge: read(loaderData.badge) }
}

export function Pending() {
  return <p>Waiting for the viewer badge</p>
}

export default function ViewerBadge({ data }: ComponentProps<Module, {}>) {
  return <p>{data.badge}</p>
}
