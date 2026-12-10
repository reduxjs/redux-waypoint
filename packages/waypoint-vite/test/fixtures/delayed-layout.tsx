import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

import type { AppStore, State } from './presentation-store'

import { Suspense, use, useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'

type Module = typeof import('./delayed-layout')

export function loader({ params, request, store }: LoaderArgs<Module, AppStore>) {
  // Simulate work that can still dispatch after the browser leaves this destination.
  const detached = params.mode === 'detached'
  const read = (path: string) =>
    fetch(
      new URL(path, process.env.LAYOUT_FIXTURE_ORIGIN ?? request.url),
      detached ? {} : { signal: request.signal },
    ).then((response) => response.text())

  const later =
    params.mode === 'ready'
      ? null
      : read(detached ? '/detached' : '/release').then(() => {
          store.dispatch({ type: 'revised' })

          if (detached) return read('/dispatched')
        })
  const remaining = params.mode === 'hydrating' ? read('/finish') : null

  return { nested: { later, remaining } }
}

export function Pending() {
  return <p>Waiting for layout data</p>
}

export function ErrorBoundary() {
  return <p>Child unavailable</p>
}

function Delayed({ later, children }: { later: Promise<unknown> | null; children: ReactNode }) {
  if (later) use(later)

  return children
}

export default function Layout({ data, children }: RouteProps<Module>) {
  const dispatch = useDispatch()
  const revision = useSelector((state: State) => state.revision)
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => setHydrated(true), [])

  return (
    <main>
      <link rel="icon" href="data:," />
      <h1>Ready layout</h1>
      <span id="layout-revision">{revision}</span>
      <button disabled={!hydrated} onClick={() => dispatch({ type: 'edited' })}>
        Edit locally
      </button>
      <Suspense fallback={<p>Waiting for the child</p>}>
        <Delayed later={data.nested.later}>{children}</Delayed>
      </Suspense>
      {data.nested.remaining && (
        <Suspense fallback={<p>More work pending</p>}>
          <Delayed later={data.nested.remaining}>
            <p>Document complete</p>
          </Delayed>
        </Suspense>
      )}
    </main>
  )
}
