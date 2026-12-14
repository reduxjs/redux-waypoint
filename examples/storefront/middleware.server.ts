import type { RequestMiddleware } from '@reduxjs/waypoint'

import { documentAttributes } from '@reduxjs/waypoint'

/** Tell screen readers which language to use for every page, including its title. */
export const middleware: RequestMiddleware[] = [
  ({ context }) => {
    context.set(documentAttributes, { html: { lang: 'en' } })
  },
]
