import type { RouteProps } from '@reduxjs/waypoint'

import { Suspense, use } from 'react'

type Module = typeof import('./forever')

/** This field ignores the request's signal and never settles. */
export function loader() {
  return { forever: new Promise<string>(() => {}) }
}

export function select() {
  return {}
}

function Forever({ forever }: { forever: Promise<string> }) {
  return <p>{use(forever)}</p>
}

export default function Page({ loaderData }: RouteProps<Module>) {
  return (
    <Suspense fallback={<p id="forever-pending">Waiting forever</p>}>
      <Forever forever={loaderData.forever} />
    </Suspense>
  )
}
