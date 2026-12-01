import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

import type { AppStore } from './presentation-store'

import { Suspense, use } from 'react'

type Module = typeof import('./delayed-layout')

export function loader({ params, request, store }: LoaderArgs<Module, AppStore>) {
  const later =
    params.mode === 'ready'
      ? null
      : fetch(new URL('/release', request.url), { signal: request.signal }).then(async (response) => {
          await response.text()
          store.dispatch({ type: 'revised' })
        })
  return { nested: { later } }
}

export function Pending() {
  return <p>Waiting for layout data</p>
}

export function Error() {
  return <p>Child unavailable</p>
}

function Delayed({ later, children }: { later: Promise<void> | null; children: ReactNode }) {
  if (later) use(later)
  return children
}

export default function Layout({ data, children }: RouteProps<Module>) {
  return (
    <main>
      <h1>Ready layout</h1>
      <Suspense fallback={<p>Waiting for the child</p>}>
        <Delayed later={data.nested.later}>{children}</Delayed>
      </Suspense>
    </main>
  )
}
