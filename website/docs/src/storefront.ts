import { strToU8, zipSync } from 'fflate'
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'yaml'

import { checkpoints, starterFiles } from '../../../examples/storefront/checkpoints/create'
import app from '../../../examples/storefront/package.json'
import { next, publishedTag } from './version'

/** Resolve ranges against this revision's catalog without installing its dependencies. */
function publicDependencies(catalog: Record<string, string>, dependencies: Record<string, string>) {
  const ranges: Record<string, string> = {}
  for (const [name, specifier] of Object.entries(dependencies)) {
    if (specifier === 'workspace:*') {
      ranges[name] = publishedTag && !next ? publishedTag.slice(1) : 'latest'
    } else if (specifier === 'catalog:') {
      const version = catalog[name]
      if (!version) throw new Error(`Missing catalog entry for ${name}`)
      ranges[name] = /^\d/.test(version) ? `^${version}` : version
    } else {
      ranges[name] = specifier
    }
  }

  return ranges
}

/** Bundle the same sources a checkpoint copies, plus the published overlays and the copy command itself. */
export function storefrontArchive(root: string) {
  const files: Record<string, Uint8Array> = {}

  function addSource(path: string) {
    const source = join(root, path)
    const entry = lstatSync(source)
    if (entry.isDirectory()) {
      for (const name of readdirSync(source)) {
        if (name.startsWith('.') || ['node_modules', 'dist', 'coverage'].includes(name)) continue
        addSource(`${path}/${name}`)
      }
    } else if (entry.isFile() && /\.(?:tsx?|svg|css|json)$/.test(path)) {
      files[path] = readFileSync(source)
    }
  }

  for (const path of starterFiles) addSource(path)
  for (const chapter of checkpoints.slice(1)) addSource('checkpoints/' + chapter.name)
  addSource('checkpoints/create.ts')
  // Releases before automatic type generation had no application declaration.
  if (existsSync(join(root, 'waypoint.d.ts'))) addSource('waypoint.d.ts')

  files['README.md'] = readFileSync(join(root, 'README.md'))
  files['LICENSE'] = readFileSync(join(root, '../../LICENSE'))
  files['.gitignore'] = strToU8('.work/\nnode_modules/\ndist/\n*.tsbuildinfo\n')

  // Each copy uses the root's binaries. Adding a copy with no dependencies shouldn't trigger another install.
  files['pnpm-workspace.yaml'] = strToU8("packages:\n  - '.work/*'\nverifyDepsBeforeRun: false\n")

  const { catalog } = parse(readFileSync(join(root, '../../pnpm-workspace.yaml'), 'utf8'))
  const manifest = {
    ...app,
    name: 'waypoint-outfitters',
    dependencies: publicDependencies(catalog, app.dependencies),
    devDependencies: publicDependencies(catalog, app.devDependencies),
  }
  files['package.json'] = strToU8(JSON.stringify(manifest, null, 2) + '\n')

  return zipSync({ 'waypoint-outfitters': files }, { mtime: new Date(1980, 0, 1) })
}
