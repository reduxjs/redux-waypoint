import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

import type { AppStore } from '../store'

type Module = typeof import('./Tabs')
type Inputs = { tab: string }

export async function loader({ props }: LoaderArgs<Module, AppStore, Inputs>) {
  if (typeof props.tab !== 'string') throw new Error('Invalid tab')

  return { heading: `The ${props.tab} tab` }
}

export function Pending() {
  return <p id="tabs-pending">Loading the tab</p>
}

export default function Tabs({ data, children }: ComponentProps<Module, Inputs> & { children: ReactNode }) {
  return (
    <section aria-label="Tabs">
      <h2>{data.heading}</h2>
      {children}
    </section>
  )
}
