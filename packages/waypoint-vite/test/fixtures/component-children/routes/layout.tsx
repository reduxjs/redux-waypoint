import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

import type { AppStore } from '../store'

import { Suspense, use, useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'

import Tabs from '../components/Tabs'
import { broke, revised } from '../store'

type Module = typeof import('./layout')

/** The revision reaches the browser in an update frame after the page starts. */
export function loader({ store }: LoaderArgs<Module, AppStore>) {
  const revision = new Promise((resolve) => setTimeout(resolve, 50)).then(() => {
    store.dispatch(revised())
  })

  return { nested: { revision } }
}

/** A child route with no ErrorBoundary of its own fails here. */
export function ErrorBoundary() {
  return <p id="layout-error">The notes failed</p>
}

/** The note renders after the revision, so its view waits for the update frame that has it. */
function AfterRevision({ revision, children }: { revision: Promise<void>; children: ReactNode }) {
  use(revision)

  return children
}

/** A client layout that passes its child route to a managed component, and picks the component's props itself. */
export default function Layout({ data, children }: RouteProps<Module>) {
  const dispatch = useDispatch()
  const [tab, setTab] = useState('first')
  const [hydrated, setHydrated] = useState(false)

  useEffect(() => setHydrated(true), [])

  return (
    <main data-hydrated={hydrated}>
      <link rel="icon" href="data:," />
      <button disabled={!hydrated} onClick={() => setTab('second')}>
        Second tab
      </button>
      <button disabled={!hydrated} onClick={() => dispatch(broke())}>
        Break the note
      </button>
      <Tabs tab={tab}>
        <Suspense fallback={<p>Waiting for the revision</p>}>
          <AfterRevision revision={data.nested.revision}>{children}</AfterRevision>
        </Suspense>
      </Tabs>
    </main>
  )
}
