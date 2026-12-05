import type { LoaderArgs, RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { State } from './presentation-store'

import { use, useEffect, useLayoutEffect, useState } from 'react'

import { deferred } from '../../../waypoint/test/helpers/async'

type Module = typeof import('./selection-page')

// Browser events release these stable inputs after the Flight response has closed.
const local = deferred<string>()
const native = deferred<string>()
const rejected = deferred<string>()

export function loader({ request, store }: LoaderArgs<Module>) {
  if (new URL(request.url).searchParams.has('wait')) store.dispatch({ type: 'choose/first' })

  async function readField(field: string) {
    const response = await fetch(new URL('/projects/selection/' + field, process.env.PROJECT_SERVICE_ORIGIN), {
      signal: request.signal,
    })
    if (!response.ok) throw new Error('Private upstream failure')

    return response.text()
  }

  return { first: readField('detail'), second: readField('update') }
}

export function select(state: State, { loaderData, read }: SelectArgs<Module>) {
  switch (state.field) {
    case 'renamed':
      return { text: 'Renamed' }
    case 'background':
      return { text: 'Cached', extra: loaderData.first }
    case 'first':
      if ('document' in globalThis) console.info('Reading the first selection field')
      return { text: read(loaderData.first) }
    case 'second':
      return { text: loaderData.second }
    case 'local':
      return { text: read(local.promise) }
    case 'native':
      return { text: 'Native' }
    case 'rejected':
      rejected.reject(new Error('Local Promise failed'))
      return { text: read(rejected.promise) }
    case 'throw':
      throw new Error('Private selector failure')
    default:
      return { text: 'Cached' }
  }
}

export function Pending() {
  return (
    <section>
      <p>Page pending</p>
      <button onClick={() => local.resolve('Local result')}>Release selection</button>
      <button onClick={() => native.resolve('Native result')}>Release native</button>
    </section>
  )
}

function NativeText({ work }: { work: Promise<string> }) {
  return <p>{use(work)}</p>
}

export default function Page({ data, loaderData, params }: RouteProps<Module>) {
  const [count, setCount] = useState(0)
  const [mounted, setMounted] = useState(false)

  useEffect(() => setMounted(true), [])
  useLayoutEffect(() => {
    console.info('Page committed')
  })

  return (
    <section>
      <p id="value">{data.text}</p>
      {'extra' in data && <p>{data.extra}</p>}
      <button disabled={!mounted} onClick={() => setCount(count + 1)}>
        Count {count}
      </button>
      {data.text === 'Native' && <NativeText work={params.boundary === 'native' ? loaderData.first : native.promise} />}
    </section>
  )
}
