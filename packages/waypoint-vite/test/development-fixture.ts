import { cp, mkdir, mkdtemp } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Give each development server a writable app root for waypoint.d.ts without copying other suites' caches. */
export async function copyDevelopmentFixture(fixture: string) {
  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  const root = await mkdtemp(join(artifacts, 'dev-fixture-'))

  await cp(fixture, root, {
    recursive: true,
    filter: (file) => !basename(file).startsWith('.') && basename(file) !== 'node_modules',
  })
  return root
}
