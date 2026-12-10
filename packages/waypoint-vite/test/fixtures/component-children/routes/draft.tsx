import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { State } from '../store'

type Module = typeof import('./draft')

/** Like the note, but without an ErrorBoundary, so its failure goes to the layout. */
export function loader() {
  const detail = Promise.reject(new Error('The draft has no detail.'))
  detail.catch(() => {})

  return { label: 'A draft', detail }
}

export function select(state: State, { loaderData, read }: SelectArgs<Module>) {
  return { label: state.notes.broken ? read(loaderData.detail) : loaderData.label }
}

export default function Draft({ data }: RouteProps<Module>) {
  return <p id="draft">{data.label}</p>
}
