import type { ComponentProps } from '@reduxjs/waypoint'

import type { AppState } from '../store'

type Module = typeof import('./NoteCount')

export function select(state: AppState) {
  return { count: state.project.notesLoaded }
}

export default function NoteCount({ data }: ComponentProps<Module, {}>) {
  return <p>Notes loaded: {data.count}</p>
}
