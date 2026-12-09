import type { RequestMiddleware } from '@reduxjs/waypoint'

import { sampleCatalog } from './catalog.server'
import { catalog } from './products-api'

/** Give each request's queries the catalog. An application could open it for the signed-in user here. */
const openCatalog: RequestMiddleware = ({ context }) => {
  context.set(catalog, sampleCatalog)
}

export const middleware: RequestMiddleware[] = [openCatalog]
