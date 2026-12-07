import type { ComponentProps, SelectArgs } from '@reduxjs/waypoint'

import type { State } from '../../query-store'

type Module = typeof import('./VisitCount')

// A selector alone has no loader to start, so the browser renders it from its own store.
export function select(state: State, _args: SelectArgs<Module, {}>) {
  return { visits: state.visits }
}

export default function VisitCount({ data }: ComponentProps<Module, {}>) {
  return <p>{`Visits ${data.visits}`}</p>
}
