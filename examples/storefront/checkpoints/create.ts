import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'

import app from '../package.json' with { type: 'json' }

export const storefront = resolve(import.meta.dirname, '..')

/** Each chapter supplies only its changed files and a page that demonstrates the result. */
export type Checkpoint = {
  name: string
  path: string
  content: string
  remove?: string[]
}

export const starter = { name: 'starter', path: '/', content: 'Take the long way.' }

/** Append completed chapters in reading order. The starter is the application itself. */
export const checkpoints: Checkpoint[] = [
  starter,
  { name: 'routes-and-navigation', path: '/products', content: 'Gear catalog' },
  { name: 'loading-data', path: '/products', content: 'Switchback 22L Daypack' },
  { name: 'dynamic-routes', path: '/products/switchback-22', content: 'A compact pack' },
  { name: 'working-with-urls', path: '/products?category=Tents&sort=price', content: 'Ridgeline Solo Tent' },
  { name: 'updating-data', path: '/cart', content: 'Your cart is empty' },
  { name: 'handling-errors', path: '/products/ridgeline-1', content: 'Out of stock' },
  { name: 'progressive-rendering', path: '/products/switchback-22', content: 'Customer reviews' },
  { name: 'reusable-components', path: '/products/alder-2', content: 'Firefly Camp Lantern' },
  { name: 'authentication-and-sessions', path: '/sign-in', content: 'Continue as Robin' },
  { name: 'forms-and-validation', path: '/checkout', content: 'Shipping details' },
  { name: 'completing-an-order', path: '/review', content: 'Pay with WayPal' },
  { name: 'adding-redux', path: '/products', content: 'Recently viewed in this list' },
  { name: 'going-to-production', path: '/products/alder-2', content: 'Customer reviews' },
]

/** The starter comes from the app itself. Only subsequent checkpoints have overlay directories. */
export function overlaysThrough(name: string, sequence = checkpoints) {
  const index = sequence.findIndex((step) => step.name === name)
  if (index < 0) {
    const choices = sequence.map((step) => step.name).join(', ')
    throw new Error(`Unknown checkpoint "${name}". Choose from: ${choices}.`)
  }

  return sequence.slice(1, index + 1)
}

// Copy only application sources. Build output, other working copies and the checkpoint tools stay behind.
export const starterFiles = [
  'cart.server.ts',
  'catalog.server.ts',
  'components',
  'middleware.server.ts',
  'orders.server.ts',
  'public',
  'routes',
  'routes.ts',
  'session.server.ts',
  'shipping.ts',
  'storefront.css',
  'tsconfig.json',
  'tsconfig.node.json',
  'vite.config.ts',
]

/** Reserve a new directory before writing a single file, even if another process picked the same name. */
function reserveDirectory(destination: string) {
  try {
    mkdirSync(destination)
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'EEXIST') {
      throw new Error(`${destination} already exists. Choose a new folder name.`)
    }
    throw error
  }
}

/** Apply complete files in reading order so a later chapter can replace an earlier chapter's work. */
export function createCopy(destination: string, chapters: Checkpoint[], overlays = import.meta.dirname) {
  reserveDirectory(destination)

  // All copies inherit one installation from their parent. Give each copy its own scripts and build outputs.
  const manifest = { private: true, type: 'module', scripts: app.scripts }
  writeFileSync(join(destination, 'package.json'), JSON.stringify(manifest, null, 2) + '\n')

  for (const file of starterFiles) {
    cpSync(join(storefront, file), join(destination, file), { recursive: true })
  }

  for (const chapter of chapters) {
    for (const file of chapter.remove ?? []) {
      if (file.split(/[/\\]/).includes('..')) throw new Error(`Invalid removal path: ${file}`)
      unlinkSync(join(destination, file))
    }

    cpSync(join(overlays, chapter.name), destination, {
      recursive: true,
      filter: (path) => !['dist', 'node_modules'].includes(basename(path)) && !path.endsWith('.tsbuildinfo'),
    })
  }

  // Each overlay can add or remove modules. Generate once from the completed copy using the shared installation.
  execFileSync(process.execPath, ['--run', 'typegen'], { cwd: destination, stdio: 'inherit' })
}

function main() {
  const [checkpoint, folder, ...extra] = process.argv.slice(2)
  if (!checkpoint || !folder || extra.length) {
    throw new Error('Usage: node checkpoints/create.ts <checkpoint> <new-folder>')
  }
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(folder)) {
    throw new Error('Choose a folder name like my-shop using lowercase letters, numbers and hyphens.')
  }

  const chapters = overlaysThrough(checkpoint)
  const work = join(storefront, '.work')
  mkdirSync(work, { recursive: true })
  createCopy(join(work, folder), chapters)
  console.log(`Created .work/${folder} from ${checkpoint}.`)
}

if (import.meta.main) {
  try {
    main()
  } catch (error) {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  }
}
