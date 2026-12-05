import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore, State } from './presentation-store'

import { SHOULD_AUTOBATCH } from '@reduxjs/toolkit'
import { useLayoutEffect, useState } from 'react'
import { useStore } from 'react-redux'

type Module = typeof import('./update-backlog')

export function loader({ request, store }: LoaderArgs<Module, AppStore>) {
  const read = fetch(new URL('/projects/backlog/update', process.env.PROJECT_SERVICE_ORIGIN), {
    signal: request.signal,
  })

  // Each plain dispatch streams as its own update frame. RTK notifies subscribers about the auto-batched dispatch
  // later, as it does for RTK Query results, so only presenting the view sends that change.
  const revised = read.then(() => {
    for (let frame = 0; frame < 20; frame++) store.dispatch({ type: 'revised' })
    store.dispatch({ type: 'revised', meta: { [SHOULD_AUTOBATCH]: true } })
  })

  return { revised }
}

export function select(state: State, { loaderData, read }: SelectArgs<Module>) {
  read(loaderData.revised)

  return { revision: state.revision }
}

export function Pending() {
  return <p>Waiting for the backlog</p>
}

export default function UpdateBacklog({ data }: RouteProps<Module>) {
  const store = useStore.withTypes<AppStore>()()
  const [firstReading] = useState(() => store.getState().revision)

  // Observe every browser commit, including one that a reload replaces.
  useLayoutEffect(() => {
    console.info('Backlog commit', data.revision, firstReading)
  }, [data.revision, firstReading])

  return <p>{`Selected ${data.revision}, first reading ${firstReading}`}</p>
}
