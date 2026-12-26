import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

// Resolve names once from the bundled directories. Never build a path from a command line argument.
const root = join(import.meta.dirname, '../dist/templates')
const templates = new Map(
  readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(root, entry.name, 'package.json')))
    .map(({ name }) => [name, join(root, name)]),
)

export const templateNames = [...templates.keys()]

export function templateDirectory(name: string) {
  const directory = templates.get(name)
  if (!directory) throw new Error(`Unknown template "${name}". Choose one of ${templateNames.join(', ')}.`)
  return directory
}

// These labels describe the examples in the picker. New examples work under their directory name right away.
const descriptions = [
  ['basic', 'Todo list', 'Routes, loaders, actions, and Redux state'],
  ['file-routing', 'Book catalog', 'File-based routing and search parameters'],
  ['rsc', 'Article reader', 'React Server Components'],
  ['streaming', 'Project dashboard', 'Streaming and deferred data'],
  ['ancestor-data', 'Project workspace', 'Reading data from a parent route'],
  ['managed-components', 'Product comparison', 'Components that load their own data'],
  ['middleware', 'Private notebook', 'Middleware, sign-in, and redirects'],
  ['forms', 'Contact editor', 'Form actions and validation'],
  ['rtk-query', 'Weather dashboard', 'Populating the RTK Query cache on the server'],
  ['activity-feed', 'Activity feed', 'API routes and infinite queries'],
  ['storefront', 'Waypoint Outfitters', 'Storefront tutorial starter'],
] as const

export function exampleOptions() {
  const remaining = new Set(templateNames)
  remaining.delete('minimal')

  const options = []
  for (const [value, label, hint] of descriptions) {
    if (!remaining.has(value)) continue
    options.push({ value, label, hint })
    remaining.delete(value)
  }
  for (const value of remaining) options.push({ value, label: value })
  return options
}
