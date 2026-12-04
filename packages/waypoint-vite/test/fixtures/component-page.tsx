import { useEffect, useState } from 'react'

import ProjectBadge from './components/ProjectBadge'

export default function Page() {
  const [ready, setReady] = useState(false)

  useEffect(() => setReady(true), [])

  return (
    <main data-hydrated={ready}>
      <ProjectBadge projectId="42" />
    </main>
  )
}
