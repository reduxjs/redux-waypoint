import type { ComponentProps, ErrorBoundaryProps, LoaderArgs, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'

import { readProjectText } from '../projects.server'
import { noteLoaded, toggleProjectIds } from '../store'

type Module = typeof import('./ProjectNote')
type Inputs = { projectId: string }

/**
 * The note has no `props` schema, so the browser can't load it for props of its own. Only props that a page rendered
 * on the server have a result.
 */
export function loader({ props, request, store }: LoaderArgs<Module, AppStore, Inputs>) {
  const text = readProjectText(props.projectId, 'update', request).then((value) => {
    store.dispatch(noteLoaded())
    return value
  })

  return { text }
}

export function select(state: AppState, { props, loaderData, read }: SelectArgs<Module, Inputs>) {
  return {
    heading: state.notes.showProjectIds ? `Note for ${props.projectId}` : 'Project note',
    text: read(loaderData.text),
  }
}

export function Pending({ projectId }: Inputs) {
  return <p role="status">Loading note for {projectId}…</p>
}

export function ErrorBoundary({ projectId, error, retry }: Inputs & ErrorBoundaryProps) {
  return (
    <p role="alert">
      Note for {projectId} is unavailable. {error.message}
      {retry && <button onClick={retry}>Retry note</button>}
    </p>
  )
}

/** Each occurrence keeps its own Saved state in React. Its buttons work once the page hydrates. */
export default function ProjectNote({ projectId, data }: ComponentProps<Module, Inputs>) {
  const [hydrated, setHydrated] = useState(false)
  const [saved, setSaved] = useState(false)
  const dispatch = useDispatch()

  useEffect(() => setHydrated(true), [])

  return (
    <article aria-label={`Note for ${projectId}`}>
      <h3>{data.heading}</h3>
      <p>{data.text}</p>
      <button aria-pressed={saved} disabled={!hydrated} onClick={() => setSaved(!saved)}>
        Save note
      </button>
      <button disabled={!hydrated} onClick={() => dispatch(toggleProjectIds())}>
        Toggle project IDs
      </button>
    </article>
  )
}
