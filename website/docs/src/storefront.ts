import { strToU8, zipSync } from 'fflate'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { checkpoints, starterFiles } from '../../../examples/storefront/checkpoints/create'
import app from '../../../examples/storefront/package.json'

/** Follow the public Waypoint release and use each installed catalog version as the floor for its range. */
function publicDependencies(root: string, dependencies: Record<string, string>) {
  const ranges: Record<string, string> = {}
  for (const [name, specifier] of Object.entries(dependencies)) {
    if (specifier === 'workspace:*') {
      ranges[name] = 'latest'
    } else if (specifier === 'catalog:') {
      const manifest = readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8')
      ranges[name] = `^${JSON.parse(manifest).version}`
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
  addSource('waypoint.d.ts')

  files['README.md'] = readFileSync(join(root, 'README.md'))
  files['LICENSE'] = readFileSync(join(root, '../../LICENSE'))
  files['.gitignore'] = strToU8('.work/\nnode_modules/\ndist/\n*.tsbuildinfo\n')

  // Each copy uses the root's binaries. Adding a copy with no dependencies shouldn't trigger another install.
  files['pnpm-workspace.yaml'] = strToU8("packages:\n  - '.work/*'\nverifyDepsBeforeRun: false\n")

  const manifest = {
    ...app,
    name: 'waypoint-outfitters',
    dependencies: publicDependencies(root, app.dependencies),
    devDependencies: publicDependencies(root, app.devDependencies),
  }
  files['package.json'] = strToU8(JSON.stringify(manifest, null, 2) + '\n')

  return zipSync({ 'waypoint-outfitters': files }, { mtime: new Date(1980, 0, 1) })
}
