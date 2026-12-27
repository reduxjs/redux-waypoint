import { execSync } from 'node:child_process'
import { cpSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parse } from 'yaml'

import pkg from './package.json' with { type: 'json' }
import { templateSources } from './template-sources.ts'

export function buildTemplates() {
  const { catalog }: { catalog: Record<string, string> } = parse(readFileSync('../../pnpm-workspace.yaml', 'utf8'))
  for (const { name, directory, files } of templateSources()) {
    const target = join('dist/templates', name)
    for (const file of files) cpSync(join(directory, file), join(target, file))
    cpSync('templates/minimal/_gitignore', join(target, '_gitignore'))

    // Resolve the same references used by the examples without shipping workspace configuration.
    const manifest = JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8'))
    for (const dependencies of [manifest.dependencies, manifest.devDependencies]) {
      for (const [dependency, range] of Object.entries(dependencies)) {
        if (range === 'workspace:*') dependencies[dependency] = pkg.version
        else if (range === 'catalog:' && catalog[dependency]) dependencies[dependency] = catalog[dependency]
        else throw new Error(`Unexpected template dependency: ${dependency}@${range}`)
      }
    }
    writeFileSync(join(target, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')

    // Generate after assembly so even --no-install projects include current declarations.
    execSync('waypoint typegen', { cwd: target, stdio: 'inherit' })
  }
}
