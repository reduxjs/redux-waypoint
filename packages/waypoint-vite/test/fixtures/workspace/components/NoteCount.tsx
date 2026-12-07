import type { ComponentProps } from '@reduxjs/waypoint'

import type { AppState } from '../store'

type Module = typeof import('./NoteCount')

/** Count the notes the server loaded. Each distinct note's loader runs once, however often the page shows it. */
export function select(state: AppState) {
  return { count: state.notes.loaded }
}

export default function NoteCount({ data }: ComponentProps<Module, {}>) {
  return <p>Notes loaded: {data.count}</p>
}
