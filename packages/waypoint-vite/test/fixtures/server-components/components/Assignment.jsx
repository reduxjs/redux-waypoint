import { useContext, useState } from 'react'

import { Viewer } from '../viewer'

export default function Assignment({ projects }) {
  const viewer = useContext(Viewer)
  const [confirmed, setConfirmed] = useState(false)

  return (
    <button id="assignment-toggle" onClick={() => setConfirmed(true)}>
      {confirmed ? 'Confirmed' : 'Confirm'} {projects.get(viewer)} for {viewer}
    </button>
  )
}
