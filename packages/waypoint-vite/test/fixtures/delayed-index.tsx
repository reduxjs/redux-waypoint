import type { RouteProps, SelectArgs } from '@reduxjs/waypoint'

import type { AppStore, State } from './presentation-store'

import { useEffect, useState } from 'react'
import { useSelector, useStore } from 'react-redux'

type Module = typeof import('./delayed-index')

export function select(state: State, { params }: SelectArgs<Module>) {
  if (params.mode === 'failed' && state.revision) throw new Error('private selection details')

  return { revision: state.revision }
}

export default function Index({ data }: RouteProps<Module>) {
  const revision = useSelector((state: State) => state.revision)
  const store = useStore.withTypes<AppStore>()()
  const [hydrated, setHydrated] = useState(false)
  const [report, setReport] = useState({ reading: 0, text: '' })

  useEffect(() => setHydrated(true), [])

  return (
    <>
      <p>{`Selected ${data.revision}, hook ${revision}`}</p>
      <button
        disabled={!hydrated}
        onClick={() => {
          const { revision: current, title, note } = store.getState()
          const text = JSON.stringify({ selected: data.revision, hook: revision, current, title, note })

          setReport(({ reading }) => ({ reading: reading + 1, text }))
        }}
      >
        Read hydrated state
      </button>
      <output data-reading={report.reading}>{report.text}</output>
    </>
  )
}
