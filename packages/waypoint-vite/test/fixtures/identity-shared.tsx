import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { State } from './presentation-store'

type Module = typeof import('./identity-shared')
type Layout = typeof import('./identity-layout')
type Middle = typeof import('./identity-middle')

/** Whether this selector can find a route. A route this file encloses at a lower occurrence is never above it. */
function finds(lookup: () => unknown) {
  try {
    lookup()
    return true
  } catch {
    return false
  }
}

/** The title makes each occurrence select again in the browser when it changes. */
export function select(state: State, { params, routeData }: SelectArgs<Module>) {
  return {
    id: params.id,
    title: state.title,
    app: routeData<Layout>('/').loaderData.app,
    findsMiddle: finds(() => routeData<Middle>('/shared/:id/mid/:mid')),
  }
}

export default function IdentityShared({ data, children }: RouteProps<Module>) {
  return (
    <section className="shared">
      <p className="shared-summary">
        Shared {data.id} in {data.app} with title {data.title}, {data.findsMiddle ? 'finds' : 'misses'} the middle
      </p>
      {children}
    </section>
  )
}
