import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { starterFiles } from '../../examples/storefront/checkpoints/create.ts'

interface TemplateSource {
  name: string
  directory: string
  files: string[]
}

/** Keep the build and release checks on the same list of application files, independent of dist. */
export function templateSources(examples = join(import.meta.dirname, '../../examples')) {
  const sources: TemplateSource[] = [
    {
      name: 'minimal',
      directory: join(import.meta.dirname, 'templates/minimal'),
      files: ['routes.ts', 'routes/home.tsx', 'tsconfig.json', 'tsconfig.node.json', 'vite.config.ts'],
    },
  ]

  for (const entry of readdirSync(examples, { withFileTypes: true })) {
    const name = entry.name
    const directory = join(examples, name)
    if (!entry.isDirectory() || !existsSync(join(directory, 'package.json'))) continue
    if (name === 'minimal' || !/^[a-z0-9][a-z0-9-]*$/.test(name)) throw new Error(`Invalid example name: ${name}`)

    const files = applicationFiles(directory, name === 'storefront' ? starterFiles : undefined)
    sources.push({ name, directory, files })
  }
  return sources
}

/** Include the manifest, generated types and shared ignore file alongside the original sources. */
export function bundledTemplateFiles(sources: TemplateSource[]) {
  return sources.flatMap(({ name, files }) =>
    ['_gitignore', 'package.json', 'waypoint.d.ts', ...files].map((file) => `dist/templates/${name}/${file}`),
  )
}

/** Only visit application directories. In particular, never walk Storefront's checkpoint overlays or working copies. */
function applicationFiles(directory: string, starter?: string[]) {
  const files: string[] = []

  function visit(parent: string) {
    for (const entry of readdirSync(join(directory, parent), { withFileTypes: true })) {
      const name = entry.name
      if (name.startsWith('.') || (!parent && starter && !starter.includes(name))) continue
      const file = parent ? `${parent}/${name}` : name

      if (entry.isDirectory()) {
        if (!parent && !['routes', 'components', 'public'].includes(name)) continue
        if (['node_modules', 'dist', 'coverage', 'test', 'tests', '__tests__'].includes(name)) continue
        visit(file)
        continue
      }

      if (!entry.isFile() || /\.(test|spec)\./.test(name) || file === 'waypoint.d.ts') continue
      if (file.startsWith('public/')) {
        if (/\.(svg|png|jpe?g|webp|gif|ico|woff2?|json)$/.test(name)) files.push(file)
      } else if (file === 'vite.config.ts' || /^tsconfig(\.node)?\.json$/.test(file)) {
        files.push(file)
      } else if (/\.(tsx?|css)$/.test(name) && !name.endsWith('.config.ts')) {
        files.push(file)
      }
    }
  }

  visit('')
  return files
}
