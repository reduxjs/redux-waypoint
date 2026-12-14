import type { ComponentLoaderArgs, ComponentProps } from '@reduxjs/waypoint'

import { readUpstream } from '../upstream'

type Module = typeof import('./Stamp')

export function loader({ request }: ComponentLoaderArgs<{}>) {
  return { stamp: readUpstream(request, '/stamp') }
}

export function Pending() {
  return <p id="stamp-pending">Stamping</p>
}

export function ErrorBoundary() {
  return <p id="stamp-error">Stamp unavailable</p>
}

export default function Stamp({ data }: ComponentProps<Module, {}>) {
  return <p id="stamp">{data.stamp}</p>
}
