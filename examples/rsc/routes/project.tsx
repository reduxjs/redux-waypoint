import type { ErrorProps, LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore, Update } from '../store'

import { Suspense, use, useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'

import { loadProject } from '../projects.server'
import { applyUpdate, rename } from '../store'

type Module = typeof import('./project')

export function loader(args: LoaderArgs<Module, AppStore>) {
  return loadProject(args)
}

export function select(state: AppState, { loaderData }: SelectArgs<Module>) {
  return { id: loaderData.id, title: state.project.title }
}

export function Pending() {
  return <p id="project-pending">Loading project details</p>
}

export function Error({ retry }: ErrorProps) {
  return (
    <section role="alert">
      <p id="project-error">Project unavailable</p>
      {retry && <button onClick={retry}>Retry project</button>}
    </section>
  )
}

function DeferredUpdate({ promise }: { promise: Promise<Update> }) {
  const update = use(promise)
  const dispatch = useDispatch<AppStore['dispatch']>()
  useEffect(() => {
    dispatch(applyUpdate(update))
  }, [dispatch, update])
  return <p id="deferred">{update.description}</p>
}

export default function Project({ data, loaderData, children }: RouteProps<Module>) {
  const dispatch = useDispatch<AppStore['dispatch']>()
  const [hydrated, setHydrated] = useState(false)
  useEffect(() => setHydrated(true), [])

  return (
    <article id="project">
      <h1>Project details for {data.id}</h1>
      <p id="selected">{data.title}</p>
      <button id="increment" disabled={!hydrated} onClick={() => dispatch(rename(`Local ${data.id}`))}>
        Rename locally
      </button>
      {children}
      <Suspense fallback={<p id="update-pending">Loading update</p>}>
        <DeferredUpdate promise={loaderData.update} />
      </Suspense>
    </article>
  )
}
