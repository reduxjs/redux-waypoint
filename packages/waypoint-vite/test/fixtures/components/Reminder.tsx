import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'

type Module = typeof import('./Reminder')
type Inputs = { topic: string }
type AppStore = LoaderArgs<Module>['store']

// A page that shows a reminder only after the user asks loads it with a request of its own.
export function loader({ props }: LoaderArgs<Module, AppStore, Inputs>) {
  if (typeof props.topic !== 'string') throw new Error('Invalid topic')

  return { text: `Remember ${props.topic}` }
}

export function Pending() {
  return <p>Reminder pending</p>
}

export default function Reminder({ loaderData }: ComponentProps<Module, Inputs>) {
  return <p>{loaderData.text}</p>
}
