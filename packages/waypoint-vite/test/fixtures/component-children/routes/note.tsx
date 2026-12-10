import type { ErrorBoundaryProps, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { State } from '../store'

type Module = typeof import('./note')

/** The detail never arrives, so the note fails once the page breaks it. */
export function loader() {
  const detail = Promise.reject(new Error('The note has no detail.'))
  detail.catch(() => {})

  return { label: 'A note', detail }
}

export function select(state: State, { loaderData, read }: SelectArgs<Module>) {
  return { label: state.notes.broken ? read(loaderData.detail) : loaderData.label, revision: state.notes.revision }
}

export function ErrorBoundary({ retry }: ErrorBoundaryProps<Module>) {
  return <p id="note-error">The note failed{retry && <button onClick={retry}>Retry the note</button>}</p>
}

export default function Note({ data }: RouteProps<Module>) {
  return (
    <p id="note">
      {data.label}, revision {data.revision}
    </p>
  )
}
