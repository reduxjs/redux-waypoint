import type { ComponentProps } from '@reduxjs/waypoint'

import { useContext, useState } from 'react'
import { ReactReduxContext, useSelector } from 'react-redux'

type Module = typeof import('./RevisionCount')

export function select(state: { revision: number }) {
  return { revision: state.revision }
}

export default function RevisionCount({ data }: ComponentProps<Module, {}>) {
  const context = useContext(ReactReduxContext)!
  const [initial] = useState(context)
  const revision = useSelector((state: { revision: number }) => state.revision)

  return (
    <output
      data-same-context={context === initial}
      data-same-subscription={context.subscription === initial.subscription}
    >
      Selected {data.revision}, hook {revision}
    </output>
  )
}
