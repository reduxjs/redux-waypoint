import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore, State } from './presentation-store'

import { useSelector, useStore } from 'react-redux'

type Module = typeof import('./quiet-layout')

export async function loader({ store, params, request }: LoaderArgs<Module, AppStore>) {
  await Promise.resolve()

  if (params.id === 'held') {
    await fetch(new URL('/projects/layout/detail', process.env.PROJECT_SERVICE_ORIGIN), { signal: request.signal })
  }

  if (params.id === 'failure') {
    if (new URL(request.url).searchParams.has('wait'))
      await fetch(new URL('/release', request.url), { signal: request.signal })
    throw new Error('private root loader failure')
  }

  store.dispatch({ type: 'revised' })

  const raw = {
    ignored: params.id === 'rejected' ? Promise.reject(new Error('private unused field')) : undefined,
    ['__proto__']: 'captured',
    empty: undefined,
  }
  if (params.id === 'record') Object.setPrototypeOf(raw, null)

  return raw
}

export function select(state: State, _args: SelectArgs<Module>) {
  return { revision: state.revision }
}

export default function Quiet({ data, loaderData, params }: RouteProps<Module>) {
  const store = useStore.withTypes<AppStore>()()
  const selected = useSelector((state: State) => state.revision)

  if (params.id === 'record') {
    return (
      <p>{`Null prototype ${Object.getPrototypeOf(loaderData) === null}, own ${loaderData.__proto__}, empty ${Object.hasOwn(loaderData, 'empty')}`}</p>
    )
  }

  // This layout deliberately omits the matched child.
  return <p>{`Selected ${data.revision}, hook ${selected}, store ${store.getState().revision}`}</p>
}
