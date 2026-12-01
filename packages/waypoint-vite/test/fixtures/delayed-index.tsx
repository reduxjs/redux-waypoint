import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { State } from './presentation-store'

import { useSelector } from 'react-redux'

type Module = typeof import('./delayed-index')

export function select(state: State, { params }: SelectArgs<Module>) {
  if (params.mode === 'failed' && state.revision) throw new Error('private selection details')
  return { revision: state.revision }
}

export default function Index({ data }: RouteProps<Module>) {
  const revision = useSelector((state: State) => state.revision)
  return <p>{`Selected ${data.revision}, hook ${revision}`}</p>
}
