import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { test } from 'node:test'

import { withBuiltExample } from './with-waypoint-server.ts'

const examples = new URL('../examples/', import.meta.url)

/** Every example directory, so a new example is covered without registering it here. */
const names = readdirSync(examples, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(new URL(`${entry.name}/package.json`, examples)))
  .map((entry) => entry.name)

for (const name of names) {
  test(`the built ${name} example serves its home page through waypoint-server`, async () => {
    const application = new URL(`${name}/`, examples)
    assert.ok(existsSync(new URL('dist/server.mjs', application)), `Build ${name} first with pnpm build`)

    await withBuiltExample(application, async (origin) => {
      // Follow redirects, so an example that sends visitors elsewhere first, such as to sign in, still answers a page.
      const document = await fetch(new URL('/', origin), { signal: AbortSignal.timeout(10_000) })

      assert.equal(document.status, 200)
      assert.match(document.headers.get('content-type') ?? '', /^text\/html\b/i)

      const html = await document.text()
      assert.match(html, /^<!doctype html>/i)
      assert.match(html, /<title>[^<]+<\/title>/)
      assert.match(html, /<\/html>\s*$/i)

      // A client navigation to the same page asks for Flight instead of HTML.
      const navigation = await fetch(document.url, {
        headers: { Accept: 'text/x-component' },
        signal: AbortSignal.timeout(10_000),
      })

      assert.equal(navigation.status, 200)
      assert.match(navigation.headers.get('content-type') ?? '', /^text\/x-component\b/i)
      await navigation.body?.cancel()
    })
  })
}
