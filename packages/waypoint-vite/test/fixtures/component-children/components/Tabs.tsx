import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'
import type { ReactNode } from 'react'

import type { AppStore } from '../store'

import * as v from 'valibot'

type Module = typeof import('./Tabs')
type Inputs = { tab: string }

/** With a props schema, the browser loads the tabs with a request of its own when the layout picks another tab. */
export const props = v.strictObject({ tab: v.string() })

export async function loader({ props }: LoaderArgs<Module, AppStore, Inputs>) {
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
