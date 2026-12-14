import type { TestContext } from 'node:test'

import type { Checkpoint } from '../examples/storefront/checkpoints/create.ts'

import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'

import { findProduct, listProducts, listReviews } from '../examples/storefront/catalog.server.ts'
import {
  checkpoints,
  createCopy,
  overlaysThrough,
  starter,
  storefront,
} from '../examples/storefront/checkpoints/create.ts'
import { containsExcerpt } from '../tools/docs-typecheck/compiler.ts'
import { pageExamples } from '../tools/docs-typecheck/examples.ts'
import { withBuiltExample } from './with-waypoint-server.ts'

const fixtures = join(import.meta.dirname, 'fixtures/storefront')
const welcome = { name: 'welcome', remove: ['routes/home.tsx'], path: '/', content: 'Welcome to the store' }
const catalog = { name: 'catalog', path: '/catalog', content: 'Gear catalog' }
const sequence = [starter, welcome, catalog]

/** Stay below the package installation, but never clean up directories belonging to readers. */
function newDestination(t: TestContext) {
  const parent = join(storefront, '.artifacts')
  mkdirSync(parent, { recursive: true })

  const directory = mkdtempSync(join(parent, 'checkpoint-'))
  t.after(() => rmSync(directory, { recursive: true, force: true, maxRetries: 3 }))
  return join(directory, 'shop')
}

test('the local catalog has products, illustrations, inventory and separate reviews', async () => {
  const products = await listProducts()
  const ids = new Set(products.map((product) => product.id))
  assert.equal(ids.size, products.length)
  assert.ok(products.some((product) => product.inventory === 0))
  assert.ok(products.some((product) => product.inventory > 0))

  for (const product of products) {
    assert.ok(Number.isInteger(product.priceCents) && product.priceCents > 0)
    assert.match(product.image, /^\/products\/[a-z0-9-]+\.svg$/)
    assert.ok(existsSync(join(storefront, 'public', product.image)), product.image)
  }

  const pack = await findProduct('switchback-22')
  assert.ok(pack)
  assert.ok((await listReviews(pack.id)).length > 0)

  const available = pack.inventory
  pack.inventory++
  assert.equal((await findProduct(pack.id))?.inventory, available)
  assert.equal(await findProduct('missing'), undefined)
})

test('a new copy starts clean and cannot replace reader edits or change the starter', (t) => {
  const copy = newDestination(t)
  const home = join(storefront, 'routes/home.tsx')
  const original = readFileSync(home, 'utf8')

  createCopy(copy, overlaysThrough('starter'))
  assert.equal(readFileSync(join(copy, 'routes/home.tsx'), 'utf8'), original)
  assert.ok(existsSync(join(copy, 'public/products/switchback-22.svg')))

  for (const name of ['dist', 'node_modules', 'tsconfig.tsbuildinfo', '.work', 'checkpoints']) {
    assert.equal(existsSync(join(copy, name)), false, name)
  }

  const edited = join(copy, 'routes/home.tsx')
  writeFileSync(edited, 'My changes')
  assert.throws(() => createCopy(copy, overlaysThrough('catalog', sequence), fixtures), /already exists/)
  assert.equal(readFileSync(edited, 'utf8'), 'My changes')
  assert.equal(readFileSync(home, 'utf8'), original)
})

test('the command rejects unknown checkpoints and folder paths', () => {
  function run(...args: string[]) {
    const result = spawnSync(process.execPath, ['checkpoints/create.ts', ...args], {
      cwd: storefront,
      encoding: 'utf8',
    })
    assert.equal(result.status, 1)
    return result.stderr
  }

  assert.match(run('unknown', 'shop'), /Unknown checkpoint "unknown".*starter/)
  assert.match(run('starter', '../shop'), /folder name/)
})

test('resuming from an earlier chapter excludes later changes', (t) => {
  const copy = newDestination(t)
  createCopy(copy, overlaysThrough('welcome', sequence), fixtures)

  assert.equal(existsSync(join(copy, 'routes/home.tsx')), false)
  assert.equal(existsSync(join(copy, 'routes/catalog.tsx')), false)
  assert.match(readFileSync(join(copy, 'routes.ts'), 'utf8'), /welcome\.tsx/)
  assert.match(readFileSync(join(copy, 'routes/welcome.tsx'), 'utf8'), /Welcome to the store/)
})

test('route listings and focused excerpts match their completed checkpoints', () => {
  for (const { name } of checkpoints.slice(1)) {
    const page = join(import.meta.dirname, '../docs/tutorial', name + '.md')
    // Later examples replace intermediate versions, like the count before the full product list.
    const examples = pageExamples(page, readFileSync(page, 'utf8')).flat()
    const files = new Map(examples.map((example) => [example.name, example.code]))
    const overlay = join(storefront, 'checkpoints', name)

    for (const file of readdirSync(overlay, { recursive: true, encoding: 'utf8' })) {
      const path = file.split(sep).join('/')
      if (path !== 'routes.ts' && !/^routes\/.*\.tsx$/.test(path)) continue

      const source = readFileSync(join(overlay, file), 'utf8')
      const excerpts = examples.filter((example) => example.checkpoint === name && example.name === path)
      if (excerpts.length) {
        for (const excerpt of excerpts) assert.ok(containsExcerpt(source, excerpt.code), `${page}:${excerpt.fenceLine}`)
      } else {
        assert.equal(files.get(path), source, `${name}: ${path}`)
      }
    }
  }
})

async function renderedPage(origin: string, path: string) {
  const response = await fetch(new URL(path, origin), { redirect: 'manual', signal: AbortSignal.timeout(10_000) })
  assert.equal(response.status, 200)
  return (await response.text()).replace(/<script\b[^]*?<\/script>|<!--[^]*?-->/gi, '')
}

/** Use each copy's scripts with the ancestor package's binaries, including on Windows. */
async function verify(copy: string, { name, path, content }: Checkpoint) {
  execFileSync(process.execPath, ['--run', 'typecheck'], { cwd: copy, encoding: 'utf8' })
  execFileSync(process.execPath, ['--run', 'build'], {
    cwd: copy,
    encoding: 'utf8',
    // The regular example build already reports Vite's future native config loader warning.
    env: { ...process.env, VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' },
  })

  await withBuiltExample(pathToFileURL(copy + sep), async (origin) => {
    const markup = await renderedPage(origin, path)
    assert.ok(markup.includes(content), `Expected "${content}" at ${path}`)

    if (name !== 'routes-and-navigation' && name !== 'loading-data') return

    const home = await renderedPage(origin, '/')
    assert.match(home, /href="\/products"/)
    assert.match(markup, /href="\/"/)
    assert.match(markup, /<h1>Gear catalog<\/h1>/)
    if (name === 'routes-and-navigation') {
      assert.doesNotMatch(markup, /<li>|Switchback 22L Daypack/)
      return
    }

    const products = await listProducts()
    const items = markup.match(/<li>[^]*?<\/li>/g) ?? []
    assert.equal(items.length, products.length)
    for (const product of products) {
      const item = items.find((row) => row.includes(product.name))
      assert.ok(item, product.name)
      assert.ok(item.includes(product.image))
      assert.ok(item.includes('$' + (product.priceCents / 100).toFixed(2)))
      assert.ok(item.includes(product.inventory > 0 ? 'In stock' : 'Out of stock'))
    }
  })
}

for (const checkpoint of checkpoints) {
  test(`fresh checkpoint ${checkpoint.name} builds and renders`, async (t) => {
    const copy = newDestination(t)
    createCopy(copy, overlaysThrough(checkpoint.name))
    await verify(copy, checkpoint)
  })
}

test('the catalog fixture builds from cumulative changes to the starter', async (t) => {
  const copy = newDestination(t)
  createCopy(copy, overlaysThrough('catalog', sequence), fixtures)
  assert.equal(existsSync(join(copy, 'routes/home.tsx')), false)
  assert.ok(existsSync(join(copy, 'routes/welcome.tsx')))
  await verify(copy, catalog)
})
