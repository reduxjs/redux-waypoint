import type { ErrorBoundaryProps, RouteProps } from '@reduxjs/waypoint'

import type { State } from './presentation-store'

import { Link, useNavigation, useRevalidate } from '@reduxjs/waypoint'
import { Suspense, useLayoutEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'

type Module = typeof import('./selection-layout')

function Controls() {
  const revalidate = useRevalidate()
  const navigation = useNavigation()
  const dispatch = useDispatch()
  const selected = useSelector((state: State) => state.field)

  return (
    <nav>
      <button onClick={revalidate}>Refresh selection</button>
      <output aria-label="Navigation">{navigation.state}</output>
      <Link to="/selection?next">Change inputs</Link>
      {['cached', 'renamed', 'background', 'first', 'second', 'local', 'native', 'rejected', 'throw'].map((field) => (
        <button key={field} aria-pressed={field === selected} onClick={() => dispatch({ type: 'choose/' + field })}>
          {field}
        </button>
      ))}
      <button onClick={() => dispatch({ type: 'omitChild' })}>Omit child</button>
      <button onClick={() => dispatch({ type: 'edited' })}>Edit note</button>
    </nav>
  )
}

export function select(state: State) {
  return { note: state.note, omitChild: state.omitChild }
}

export function Pending() {
  return (
    <section>
      <p>Layout pending</p>
      <Controls />
    </section>
  )
}

export function ErrorBoundary({ error, retry }: ErrorBoundaryProps) {
  return (
    <section>
      <p>Layout error: {error.message}</p>
      {retry && <button onClick={retry}>Retry selection</button>}
      <Controls />
    </section>
  )
}

export default function Layout({ data, params, children }: RouteProps<Module>) {
  const [shown, setShown] = useState(true)

  useLayoutEffect(() => {
    console.info('Layout committed')
  })

  const content =
    params.boundary === 'native' ? <Suspense fallback={<p>Inline pending</p>}>{children}</Suspense> : children

  return (
    <main>
      <link rel="icon" href="data:," />
      <Controls />
      <p id="note">{data.note}</p>
      <button onClick={() => setShown(!shown)}>Toggle child</button>
      {data.omitChild ? <p>Child omitted</p> : shown && content}
    </main>
  )
}
