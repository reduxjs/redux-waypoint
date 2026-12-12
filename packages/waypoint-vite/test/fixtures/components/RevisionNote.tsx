import type { ComponentProps, LoaderArgs, SelectArgs } from '@reduxjs/waypoint'

type Module = typeof import('./RevisionNote')
type AppStore = LoaderArgs<Module>['store']

export function loader({ store }: LoaderArgs<Module, AppStore, {}>) {
  const revised = Promise.resolve().then(() => {
    store.dispatch({ type: 'revised' })
  })

  return { revised }
}

// The selection settles only after the loader's dispatch.
export function select(state: { revision?: number }, { loaderData, read }: SelectArgs<Module, {}>) {
  read(loaderData.revised)

  return { revision: state.revision ?? 0 }
}

export function Pending() {
  return <p>Waiting for the revision note</p>
}

export default function RevisionNote({ data }: ComponentProps<Module, {}>) {
  return <p>{`Component revision ${data.revision}`}</p>
}
