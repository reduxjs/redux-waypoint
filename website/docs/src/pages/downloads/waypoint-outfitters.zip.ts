import { resolve } from 'node:path'

import { storefrontArchive } from '../../storefront'

/** Astro serves the current sources in development and writes the ZIP as a static file at build time. */
export function GET() {
  const archive = storefrontArchive(resolve('../../examples/storefront'))
  return new Response(archive, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': 'attachment; filename="waypoint-outfitters.zip"',
    },
  })
}
