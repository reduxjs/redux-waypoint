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
import { validateShipping } from '../examples/storefront/shipping.ts'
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

test('shipping validation trims only expected fields and reports each bad field', () => {
  const input = {
    name: '  Robin Trail ',
    email: ' robin@example.com ',
    street: '12 Pine Lane',
    city: 'Boulder',
    region: 'CO',
    postal: '80302',
    extra: 'not part of the address',
  }
  const { shipping, issues } = validateShipping(input)
  assert.deepEqual(issues, [])
  assert.equal(shipping.name, 'Robin Trail')
  assert.equal(shipping.email, 'robin@example.com')
  assert.ok(!('extra' in shipping))

  const invalid = validateShipping({ ...input, email: 'robin.example', street: ['one', 'two'], city: '   ' })
  assert.deepEqual(invalid.issues.map((issue) => issue.path?.[0]).sort(), ['city', 'email', 'street'])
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

  const declarations = readFileSync(join(copy, 'waypoint.d.ts'), 'utf8')
  assert.match(declarations, /welcome\.tsx/)
  assert.doesNotMatch(declarations, /home\.tsx|catalog\.tsx/)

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

async function renderedPage(origin: string, path: string, cookie = '') {
  const response = await fetch(new URL(path, origin), {
    headers: { cookie },
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  })
  assert.equal(response.status, 200)
  return (await response.text()).replace(/<script\b[^]*?<\/script>|<!--[^]*?-->/gi, '')
}

/** Collect the first render separately so a buffered response can't pass just by including the fallback. */
async function checkStream(origin: string) {
  const response = await fetch(origin + '/products/switchback-22', { signal: AbortSignal.timeout(10000) })
  assert.ok(response.body)
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader()
  let html = ''
  while (!html.includes('Loading reviews')) {
    const part = await reader.read()
    assert.ok(!part.done, 'Expected a pending review section')
    html += part.value
  }
  assert.ok(html.includes('<h1>Switchback 22L Daypack</h1>'))
  assert.ok(html.includes('$79.00'))
  assert.ok(!html.includes('Fits my lunch'))
  while (true) {
    const part = await reader.read()
    if (part.done) break
    html += part.value
  }
  assert.ok(html.includes('Fits my lunch'))
}

/** A form can be submitted after its original session has ended. */
async function submit(
  origin: string,
  path: string,
  cookie: string,
  fields: Record<string, string>,
  submittedCookie = cookie,
) {
  const page = await renderedPage(origin, path, cookie)
  const field = page.match(/name="(\$waypoint-action:[^"]+)"/)?.[1]
  assert.ok(field, path)
  return fetch(origin + path, {
    method: 'POST',
    headers: { cookie: submittedCookie, origin },
    body: new URLSearchParams({ [field]: '', ...fields }),
    redirect: 'manual',
  })
}

async function prepareCart(origin: string) {
  const path = '/products/eddy-flask'
  const product = await fetch(origin + path)
  assert.match(product.headers.get('set-cookie') ?? '', /^outfitters=[^;]+; Path=\/; HttpOnly; SameSite=Lax$/)
  assert.equal(product.headers.get('cache-control'), 'private, no-store')
  const cookie = product.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie)
  // The Add button calls a JSON action. Read the owner that the server sent for this page.
  const owner = (await product.text()).replaceAll('\\"', '"').match(/"owner":"([^"]+)","names":\["add"\]/)?.[1]
  assert.ok(owner)
  for (const [quantity, status] of [
    [-1, 422],
    [1.5, 422],
    [1, 200],
    [1, 422],
  ] as const) {
    const added = await fetch(origin + path, {
      method: 'POST',
      headers: { cookie, origin, 'content-type': 'application/json', 'x-waypoint-action': owner + ':add' },
      body: JSON.stringify(quantity),
    })
    assert.equal(added.status, status)
    await added.body?.cancel()
  }
  assert.match(await renderedPage(origin, '/cart', cookie), /Subtotal \$28\.00/)
  assert.match(await renderedPage(origin, '/cart'), /Your cart is empty/)
  return cookie
}

async function prepareCheckout(origin: string, review: boolean) {
  const anonymous = await prepareCart(origin)
  const checkout = await fetch(origin + '/checkout', { headers: { cookie: anonymous }, redirect: 'manual' })
  assert.equal(checkout.status, 303)
  const signIn = checkout.headers.get('location')
  assert.equal(signIn, '/sign-in?next=checkout')

  const login = await submit(origin, signIn, anonymous, {})
  assert.equal(login.status, 303)
  assert.equal(login.headers.get('location'), '/checkout')
  const cookie = login.headers.get('set-cookie')?.split(';')[0]
  assert.ok(cookie && cookie !== anonymous)

  // The form was rendered for a customer, but the session that submits it must still be checked.
  const signedOut = await submit(origin, '/checkout', cookie, {}, anonymous)
  assert.equal(signedOut.status, 303)
  assert.equal(signedOut.headers.get('location'), signIn)

  const invalid = await submit(origin, '/checkout', cookie, {
    name: 'Robin Trail',
    email: 'robin.example',
    extra: 'unlisted-field-marker',
  })
  assert.equal(invalid.status, 422)
  const html = await invalid.text()
  assert.match(html, /City is required/)
  assert.match(html, /value="robin.example"/)
  assert.match(html, /aria-describedby="email-error"/)
  assert.doesNotMatch(html, /unlisted-field-marker/)
  if (review) {
    const valid = await submit(origin, '/checkout', cookie, {
      name: 'Robin Trail',
      email: 'robin@example.com',
      street: '12 Pine Lane',
      city: 'Boulder',
      region: 'CO',
      postal: '80302',
    })
    assert.equal(valid.status, 303)
    assert.equal(valid.headers.get('location'), '/review')
  }
  return cookie
}

/** Use each copy's scripts with the ancestor package's binaries, including on Windows. */
async function verify(copy: string, { name, path, content }: Checkpoint) {
  execFileSync(process.execPath, ['--run', 'typegen', '--', '--check'], { cwd: copy, encoding: 'utf8' })
  execFileSync(process.execPath, ['--run', 'typecheck'], { cwd: copy, encoding: 'utf8' })
  execFileSync(process.execPath, ['--run', 'build'], {
    cwd: copy,
    encoding: 'utf8',
    // The regular example build already reports Vite's future native config loader warning.
    env: { ...process.env, VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' },
  })

  await withBuiltExample(pathToFileURL(copy + sep), async (origin) => {
    const checkout = name === 'forms-and-validation' || name === 'completing-an-order'
    const cookie = checkout ? await prepareCheckout(origin, path === '/review') : ''
    const markup = await renderedPage(origin, path, cookie)
    assert.ok(markup.includes(content), `Expected "${content}" at ${path}`)

    if (name === 'dynamic-routes' || name === 'progressive-rendering') {
      const missing = await fetch(origin + '/products/missing')
      assert.equal(missing.status, 404)
      assert.match(await missing.text(), /Product not found/)
    }
    if (name === 'working-with-urls') {
      assert.match(markup, /Ridgeline Solo Tent[^]*Alder Two-Person Tent[^]*Meadow Four-Person Tent/)
      assert.doesNotMatch(markup, /Eddy Trail Flask/)
      assert.match(await renderedPage(origin, '/products?q=Lantern&category=Tents'), /No matching gear/)
      assert.match(
        await renderedPage(origin, '/products?category=Tents&category=Backpacks&sort=bad'),
        /Eddy Trail Flask/,
      )
    }
    if (name === 'updating-data') await prepareCart(origin)
    if (name === 'handling-errors') assert.match(markup, /<button disabled/)
    if (name === 'progressive-rendering') {
      await checkStream(origin)
      assert.match(await renderedPage(origin, '/products/eddy-30'), /No reviews yet/)
    }
    if (name === 'authentication-and-sessions') {
      const account = await fetch(origin + '/account', { redirect: 'manual' })
      assert.equal(account.status, 303)
      assert.equal(account.headers.get('location'), '/sign-in')
    }
    if (name === 'completing-an-order') {
      for (const path of ['/review', '/orders/missing']) {
        const denied = await fetch(origin + path, { redirect: 'manual' })
        assert.equal(denied.headers.get('location'), '/sign-in')
      }

      for (const query of ['next=https://example.org', 'next=checkout&next=checkout']) {
        const login = await submit(origin, '/sign-in?' + query, '', {})
        assert.equal(login.headers.get('location'), '/account')
      }

      const order = await submit(origin, '/review', cookie, {})
      assert.equal(order.status, 303)
      const location = order.headers.get('location')
      assert.ok(location?.startsWith('/orders/') && location)
      assert.match(await renderedPage(origin, location, cookie), /Order confirmed/)
    }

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
