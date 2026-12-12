import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'

import type { AppStore } from '../store'

import { readUpstream } from '../upstream'

type Module = typeof import('./Stamp')
type Inputs = { topic?: string }

/** A stamp for a topic reads that topic's stamp. Without one, it reads the general stamp. */
export function loader({ request, props }: LoaderArgs<Module, AppStore, Inputs>) {
  if (props.topic !== undefined && (typeof props.topic !== 'string' || !/^[\w-]+$/.test(props.topic))) {
    throw new Error('Invalid stamp topic')
  }

  return { stamp: readUpstream(request, props.topic ? `/stamp/${props.topic}` : '/stamp') }
}

export function Pending() {
  return <p id="stamp-pending">Stamping</p>
}

export default function Stamp({ data }: ComponentProps<Module, Inputs>) {
  return <p id="stamp">{data.stamp}</p>
}
