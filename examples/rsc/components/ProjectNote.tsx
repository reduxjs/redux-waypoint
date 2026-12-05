import type { ComponentProps, ErrorProps, LoaderArgs, SelectArgs } from '@reduxjs/waypoint'

import type { AppState, AppStore } from '../store'

import { useEffect, useState } from 'react'
import { useDispatch } from 'react-redux'

import { readProjectText } from '../projects.server'
import { noteLoaded, toggleNoteIds } from '../store'

type Module = typeof import('./ProjectNote')
type Inputs = { projectId: string }

export function loader({ props, request, store }: LoaderArgs<Module, AppStore, Inputs>) {
  if (props.projectId === 'archived') throw new globalThis.Error('Archived notes are unavailable')

  const text = readProjectText(props.projectId, 'update', request).then((value) => {
    store.dispatch(noteLoaded())

    return value
  })

  return { text }
}

export function select(state: AppState, { props, loaderData, read }: SelectArgs<Module, Inputs>) {
  return {
    heading: state.project.showNoteIds ? 'Note for ' + props.projectId : 'Project note',
    text: read(loaderData.text),
  }
}

export function Pending({ projectId }: Inputs) {
  return <p role="status">Loading note for {projectId}…</p>
}

export function Error({ projectId, error, retry }: Inputs & ErrorProps) {
  return (
    <p role="alert">
      Note for {projectId} is unavailable. {error.message}
      {retry && <button onClick={retry}>Retry note</button>}
    </p>
  )
}

export default function ProjectNote({ projectId, data }: ComponentProps<Module, Inputs>) {
  const [hydrated, setHydrated] = useState(false)
  const [saved, setSaved] = useState(false)
  const dispatch = useDispatch()

  useEffect(() => setHydrated(true), [])

  return (
    <article aria-label={'Note for ' + projectId}>
      <h3>{data.heading}</h3>
      <p>{data.text}</p>
      <button aria-pressed={saved} disabled={!hydrated} onClick={() => setSaved(!saved)}>
        Save note
      </button>
      <button disabled={!hydrated} onClick={() => dispatch(toggleNoteIds())}>
        Toggle project IDs
      </button>
    </article>
  )
}
