import {
  constants,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { basename, join, relative, resolve } from 'node:path'

import { templateDirectory } from './templates'

export function projectDirectory(directory: string) {
  if (!directory.trim()) throw new Error('Choose a project directory.')
  const root = resolve(directory)
  const name = basename(root)
    .toLowerCase()
    .replace(/[^a-z0-9._~-]+/g, '-')
    .replace(/^[._-]+|-+$/g, '')
  if (!name || name.length > 214 || name === 'node_modules' || name === 'favicon.ico') {
    throw new Error(`Cannot use "${directory}" as a package name. Choose a directory like my-app.`)
  }

  if (existsSync(root)) {
    if (!statSync(root).isDirectory()) throw new Error(`"${directory}" is not a directory.`)
    if (readdirSync(root).some((file) => file !== '.git')) {
      throw new Error(`"${directory}" is not empty. Choose an empty directory to avoid overwriting files.`)
    }
  }

  return { directory, root, name }
}

/** Use exclusive writes even if another process creates a file after the directory check. */
export function writeProject(root: string, name: string, template: string) {
  const source = templateDirectory(template)
  mkdirSync(root, { recursive: true })
  for (const entry of readdirSync(source, { recursive: true, withFileTypes: true })) {
    const file = join(entry.parentPath, entry.name)
    const destination = join(root, relative(source, file))
    if (entry.isDirectory()) {
      mkdirSync(destination)
    } else if (file === join(source, 'package.json')) {
      const manifest = JSON.parse(readFileSync(file, 'utf8'))
      manifest.name = name
      writeFileSync(destination, JSON.stringify(manifest, null, 2) + '\n', { flag: 'wx' })
    } else {
      // npm can omit .gitignore files from a tarball.
      copyFileSync(file, entry.name === '_gitignore' ? join(root, '.gitignore') : destination, constants.COPYFILE_EXCL)
    }
  }
}
