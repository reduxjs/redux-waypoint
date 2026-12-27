import { preview } from 'astro'
import { strFromU8, unzipSync } from 'fflate'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempDisposableSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

import { buildDocs } from '../build.ts'

const repository = resolve(import.meta.dirname, '../../..')
const introduction = 'getting-started/introduction/'
const name = '@reduxjs/waypoint'

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

/** Two releases of a tiny site, with the real Starlight presentation and starter download. */
function createReleases(root: string) {
  function write(file: string, source: string) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), source)
  }

  function release(version: string) {
    write('packages/waypoint/package.json', JSON.stringify({ name, version }))
    git(root, 'add', '.')
    git(root, '-c', 'user.name=Test', '-c', 'user.email=test@example.org', 'commit', '-qm', version)
    git(root, 'tag', 'v' + version)
  }

  mkdirSync(root)
  git(root, 'init', '-q')
  git(root, 'config', 'commit.gpgsign', 'false')
  git(root, 'config', 'tag.gpgsign', 'false')

  for (const file of [
    'LICENSE',
    'pnpm-workspace.yaml',
    'examples/storefront',
    'website/shared/metadata.ts',
    'website/docs/package.json',
    'website/docs/public',
    'website/docs/src',
  ]) {
    cpSync(join(repository, file), join(root, file), {
      recursive: true,
      filter: (path) => !['node_modules', 'dist', '.work', '.artifacts'].includes(basename(path)),
    })
  }

  // The first tag predates the separate sidebar file and version selector.
  write(
    'website/docs/astro.config.ts',
    `function section(directory: string) {
  return { autogenerate: { directory: '../../docs/' + directory } }
}
export default {
  sidebar: [
    section('getting-started'),
  ],
}`,
  )
  write('website/docs/src/SiteTitle.astro', 'Old header')
  write('website/docs/public/revision.txt', 'published')
  write('examples/storefront/README.md', 'Published starter')
  write('docs/getting-started/introduction.md', '---\ntitle: Introduction\n---\n## Start\n\nPublished routing.')
  release('0.1.0')

  for (const file of ['astro.config.ts', 'src/SiteTitle.astro']) {
    cpSync(join(repository, 'website/docs', file), join(root, 'website/docs', file))
  }
  write('website/docs/sidebar.ts', "export const sidebar = ['getting-started/introduction', 'guides/api-routes']")
  write('website/docs/public/revision.txt', 'development')
  write('examples/storefront/README.md', 'Development starter')
  write(
    'docs/getting-started/introduction.md',
    '---\ntitle: Introduction\n---\n## Start\n\nSee [routing](../guides/api-routes.md#json).',
  )
  write('docs/guides/api-routes.md', '---\ntitle: API Routes\n---\n## JSON\n\nDevelopment routing.')
  release('0.2.0')
  git(root, 'tag', 'v0.3.0') // A tag alone cannot validate a release.
}

test('a shallow PR build follows npm latest independently of the checkout', async (t) => {
  mkdirSync('.artifacts', { recursive: true })
  using work = mkdtempDisposableSync(resolve('.artifacts/versions-'))
  const remote = join(work.path, 'upstream')
  const checkout = join(work.path, 'pr')
  createReleases(remote)
  const origin = pathToFileURL(remote).href
  git(work.path, 'clone', '--quiet', '--depth=1', '--no-tags', origin, checkout)
  assert.equal(git(checkout, 'rev-parse', '--is-shallow-repository'), 'true')

  // Redirect only this test process's GitHub fetches to the local tags.
  process.env.GIT_CONFIG_COUNT = '1'
  process.env.GIT_CONFIG_KEY_0 = `url.${origin}.insteadOf`
  process.env.GIT_CONFIG_VALUE_0 = 'https://github.com/reduxjs/redux-waypoint.git'

  delete process.env.WAYPOINT_DOCS_VERSION
  let latest = '0.1.0'
  let lookups = 0
  t.mock.method(globalThis, 'fetch', async (url: string) => {
    if (url !== 'https://registry.npmjs.org/@reduxjs%2fwaypoint') throw new Error(`Unexpected fetch: ${url}`)
    lookups++
    return Response.json({ name, 'dist-tags': { latest } })
  })

  const site = join(checkout, 'website/docs')
  const dist = join(site, 'dist')
  const commit = git(checkout, 'rev-parse', 'HEAD')
  const read = (file: string) => readFileSync(join(dist, file), 'utf8')
  const article = 'guides/api-routes/'

  writeFileSync(join(site, 'public/revision.txt'), 'Uncommitted edit')
  await buildDocs(site)
  assert.equal(lookups, 1)
  assert.equal(git(checkout, 'tag'), '')

  await t.test('a guide and its sidebar entry can ship in Next first', () => {
    assert.equal(read('revision.txt'), 'published')
    assert.equal(read('next/revision.txt'), 'Uncommitted edit')
    assert.equal(existsSync(join(dist, article, 'index.html')), false)
    assert.equal(existsSync(join(dist, 'next/sitemap-index.xml')), false)
    assert.doesNotMatch(read(introduction + 'index.html'), /api-routes/)
    assert.ok(read('next/' + introduction + 'index.html').includes(`href="/docs/next/${article}#json"`))
  })

  await t.test('each tutorial includes its own starter and dependencies', () => {
    const starter = 'downloads/waypoint-outfitters.zip'
    for (const [prefix, version] of [
      ['', '0.1.0'],
      ['next/', 'latest'],
    ] as const) {
      const files = unzipSync(readFileSync(join(dist, prefix, starter)))
      const manifest = JSON.parse(strFromU8(files['waypoint-outfitters/package.json']!))
      assert.equal(manifest.dependencies[name], version)
      assert.equal(
        strFromU8(files['waypoint-outfitters/README.md']!),
        prefix ? 'Development starter' : 'Published starter',
      )
    }
  })

  const server = await preview({ root: site, server: { port: 0, host: '127.0.0.1' } })
  t.after(() => server.stop())
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const baseURL = `http://127.0.0.1:${server.port}`
  const page = await browser.newPage({ baseURL })
  const button = page.getByRole('button', { name: /Documentation version/ })
  const menu = page.getByRole('navigation', { name: 'Documentation versions' })

  for (const [width, colorScheme] of [
    [1280, 'light'],
    [1280, 'dark'],
    [360, 'light'],
    [360, 'dark'],
  ] as const) {
    await t.test(`switch pages and fall back to the introduction at ${width}px in ${colorScheme} mode`, async () => {
      await page.setViewportSize({ width, height: 800 })
      await page.emulateMedia({ colorScheme })
      const path = introduction + '?from=pr#start'
      await page.goto('/docs/' + path)
      assert.ok((await button.innerText()).includes('v0.1.0'))
      assert.equal(await page.locator('html').getAttribute('data-theme'), colorScheme)

      await button.press('Enter')
      await page.keyboard.press('Tab')
      await page.keyboard.press('Tab')
      await page.keyboard.press('Enter')
      await page.waitForURL(baseURL + '/docs/next/' + path)

      await page.goto('/docs/next/' + article + '?from=pr#json')
      await button.click()
      await menu.getByRole('link', { name: /Latest/ }).click()
      await page.waitForURL(baseURL + '/docs/' + introduction + '?from=pr')
    })
  }

  for (const base of ['/docs/', '/docs/next/']) {
    await t.test(`Pagefind results stay within ${base}`, async () => {
      await page.goto(base + introduction)
      await page.getByRole('button', { name: 'Search' }).click()
      await page.locator('.pagefind-ui__search-input').fill('routing')
      const results = page.locator('.pagefind-ui__result-title a:not([href*="#"])')
      await results.first().waitFor()
      await page.locator('.pagefind-ui__result-title.pagefind-ui__loading').first().waitFor({ state: 'detached' })
      const urls = await results.evaluateAll((links) => links.map((link) => link.getAttribute('href')).sort())
      assert.deepEqual(urls, base === '/docs/' ? [base + introduction] : [base + introduction, base + article].sort())
    })
  }

  await t.test('changing the dist-tag keeps both versions of now-identical pages', async () => {
    latest = '0.2.0'
    await buildDocs(site)
    assert.equal(lookups, 2)
    assert.equal(git(checkout, 'rev-parse', 'HEAD'), commit)
    for (const prefix of ['', 'next/']) {
      const html = read(prefix + article + 'index.html')
      assert.match(html, /v0\.2\.0 \(Latest\)/)
      assert.ok(html.includes('href="/docs/guides/api-routes/"'))
      assert.ok(html.includes('href="/docs/next/guides/api-routes/"'))
    }
  })

  await t.test('an invalid dist-tag or mismatched release leaves the last successful build intact', async () => {
    latest = 'bad-version'
    await assert.rejects(buildDocs(site), /Could not resolve the published version/)
    process.env.WAYPOINT_DOCS_VERSION = '0.3.0'
    await assert.rejects(buildDocs(site), /Invalid documentation snapshot/)
    assert.equal(lookups, 3)
    assert.match(read(introduction + 'index.html'), /v0\.2\.0 \(Latest\)/)
    assert.deepEqual(readdirSync(join(site, '.artifacts')), [])
  })
})
