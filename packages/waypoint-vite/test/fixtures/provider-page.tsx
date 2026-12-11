import type { State } from './presentation-store'

import { useEffect, useState } from 'react'
import { useDispatch, useSelector } from 'react-redux'

import RevisionCount from './components/RevisionCount'

export default function ProviderPage() {
  const [hydrated, setHydrated] = useState(false)
  const revision = useSelector((state: State) => state.revision)
  const dispatch = useDispatch()

  useEffect(() => setHydrated(true), [])

  return (
    <main>
      <button onClick={() => dispatch({ type: 'revised' })}>Revise {revision}</button>
      {hydrated && <RevisionCount />}
    </main>
  )
}
