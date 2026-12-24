import { execSync } from 'node:child_process'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { parse } from 'yaml'

import pkg from './package.json' with { type: 'json' }

export function buildTemplate() {
  const { catalog }: { catalog: Record<string, string> } = parse(readFileSync('../../pnpm-workspace.yaml', 'utf8'))
  const target = 'dist/templates/minimal'
  cpSync('templates/minimal', target, { recursive: true })

  // Resolve the same references used by the examples without shipping workspace configuration.
  const file = target + '/package.json'
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  for (const dependencies of [manifest.dependencies, manifest.devDependencies]) {
    for (const [name, range] of Object.entries(dependencies)) {
      if (range === 'workspace:*') dependencies[name] = pkg.version
      else if (range === 'catalog:' && catalog[name]) dependencies[name] = catalog[name]
      else throw new Error(`Unexpected template dependency: ${name}@${range}`)
    }
  }
  writeFileSync(file, JSON.stringify(manifest, null, 2) + '\n')

  // Generate after assembly so even --no-install projects include current declarations.
  execSync('waypoint typegen', { cwd: target, stdio: 'inherit' })
}
