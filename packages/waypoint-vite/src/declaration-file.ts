import { randomUUID } from 'node:crypto'
import { link, lstat, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { declarationHeader } from './declarations'

async function readDeclarations(file: string) {
  const stats = await lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'ENOENT') throw error
  })
  if (!stats) return

  // A checkout may have converted the committed file to CRLF.
  const source = stats.isFile() ? (await readFile(file, 'utf8')).replaceAll('\r\n', '\n') : ''
  if (!source.startsWith(declarationHeader + '\n')) {
    throw new Error(`"${file}" has no Waypoint generation header. Move it aside before running \`waypoint typegen\`.`)
  }

  return source
}

/** Check separately so validation can never create or repair the file. */
export async function checkDeclarations(root: string, expected: string) {
  const file = join(root, 'waypoint.d.ts')
  const current = await readDeclarations(file)
  if (current === expected) return

  const problem = current === undefined ? 'missing' : 'out of date'
  throw new Error(`"${file}" is ${problem}. Run \`waypoint typegen\` to regenerate it.`)
}

/** Publish a complete file in one operation, leaving unchanged files alone for editors and watchers. */
export async function writeDeclarations(root: string, source: string) {
  const file = join(root, 'waypoint.d.ts')
  const current = await readDeclarations(file)
  if (current === source) return

  const temporary = join(root, `.waypoint-${randomUUID()}.tmp`)
  try {
    await writeFile(temporary, source, { flag: 'wx' })
    // On first generation, don't replace a file created since we checked for ownership.
    if (current === undefined) await link(temporary, file)
    else await rename(temporary, file)
  } finally {
    await rm(temporary, { force: true })
  }
}
