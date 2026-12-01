import type { ErrorProps, RouteProps } from '@reduxjs/waypoint'

import type { State } from './presentation-store'

import { useLayoutEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'

type Module = typeof import('./selection-layout')

function Controls() {
  const dispatch = useDispatch()
  const selected = useSelector((state: State) => state.field)
  return (
    <nav>
      {['cached', 'renamed', 'background', 'first', 'second', 'local', 'native', 'throw'].map((field) => (
        <button key={field} aria-pressed={field === selected} onClick={() => dispatch({ type: 'choose/' + field })}>
          {field}
        </button>
      ))}
      <button onClick={() => dispatch({ type: 'edited' })}>Edit note</button>
    </nav>
  )
}

export function select(state: State) {
  return { note: state.note }
}

export function Pending() {
  return (
    <section>
      <p>Layout pending</p>
      <Controls />
    </section>
  )
}

export function Error({ error }: ErrorProps) {
  return (
    <section>
      <p>Layout error: {error.message}</p>
      <Controls />
    </section>
  )
}

export default function Layout({ data, children }: RouteProps<Module>) {
  const [shown, setShown] = useState(true)
  useLayoutEffect(() => {
    console.info('Layout committed')
  })
  return (
    <main>
      <link rel="icon" href="data:," />
      <Controls />
      <p id="note">{data.note}</p>
      <button onClick={() => setShown(!shown)}>Toggle child</button>
      {shown && children}
    </main>
  )
}
