import { execFileSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const tsc = fileURLToPath(new URL('bin/tsc', import.meta.resolve('typescript/package.json')))
const waypoint = fileURLToPath(new URL('../../packages/waypoint/', import.meta.url))

/** Use the package exports map in an isolated app, including on a clean CI runner.
 * Only the application dependencies come from the existing pnpm installation.
 */
export async function withConsumer(run: (directory: string) => void | Promise<void>) {
  const directory = await mkdtemp(join(tmpdir(), 'waypoint-types-'))

  try {
    await cp(new URL('./consumer/', import.meta.url), directory, {
      recursive: true,
      filter: (path) => !['dist', 'node_modules'].includes(basename(path)) && !path.endsWith('.tsbuildinfo'),
    })

    const modules = join(directory, 'node_modules')
    const packed = join(modules, '@reduxjs/waypoint')
    await mkdir(packed, { recursive: true })

    const archive = await readFile(join(waypoint, '.artifacts/package.tgz'))

    execFileSync('tar', ['--strip-components', '1', '-xzf', '-'], { cwd: packed, input: archive })
    await rename(join(directory, 'database'), join(modules, 'waypoint-probe-db'))

    for (const name of [
      '@standard-schema/spec',
      '@types/node',
      '@types/react',
      '@reduxjs/toolkit',
      'react',
      'react-dom',
      'react-redux',
      'zod',
    ]) {
      const link = join(modules, name)

      await mkdir(dirname(link), { recursive: true })
      await symlink(await realpath(join(waypoint, 'node_modules', name)), link, 'junction')
    }

    await run(directory)
  } finally {
    await rm(directory, { recursive: true, force: true, maxRetries: 3 })
  }
}
