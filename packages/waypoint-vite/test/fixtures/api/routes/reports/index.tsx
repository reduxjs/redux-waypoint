import type { loader } from './[id]/index.api'

import Summary from '../../components/Summary'

export type Report = ReturnType<typeof loader>

export default function Index() {
  return <Summary />
}
