import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'

import * as v from 'valibot'

type Module = typeof import('./Reminder')
type Inputs = { topic: string }
type AppStore = LoaderArgs<Module>['store']

// A page that shows a reminder only after the user asks loads it with a request of its own.
export const props = v.strictObject({ topic: v.string() })

export function loader({ props }: LoaderArgs<Module, AppStore, Inputs>) {
  return { text: `Remember ${props.topic}` }
}

export function Pending() {
  return <p>Reminder pending</p>
}

export default function Reminder({ loaderData }: ComponentProps<Module, Inputs>) {
  return <p>{loaderData.text}</p>
}
