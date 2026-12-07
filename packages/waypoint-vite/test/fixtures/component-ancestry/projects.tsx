import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import CatalogStamp from './components/CatalogStamp'
import { nextVisit } from './visits.server'

type Module = typeof import('./projects')

export function loader(_args: LoaderArgs<Module>) {
  return { visit: nextVisit('projects') }
}

/** The catalog encloses every project, and shows a component that reads the catalog from above them. */
export default function Projects({ children }: RouteProps<Module>) {
  return (
    <section aria-label="Catalog">
      <CatalogStamp label="Catalog stamp" />
      {children}
    </section>
  )
}
