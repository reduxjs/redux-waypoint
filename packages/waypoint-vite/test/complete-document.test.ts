import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createBuilder } from 'vite'
import { afterAll, beforeAll, expect, test } from 'vitest'

import { defineRoutes, route } from '../../waypoint/src/index'
import { waypoint } from '../src'
import { sourceAliases } from './source-aliases'

type Handler = (request: Request) => Promise<Response>

let handle: Handler
let directory: string

beforeAll(async () => {
  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  directory = await mkdtemp(join(artifacts, 'complete-'))

  const builder = await createBuilder({
    root: fileURLToPath(new URL('./fixtures/', import.meta.url)),
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [
      waypoint({ routes: defineRoutes([route('notes', './complete-document.tsx')]), store: './presentation-store.ts' }),
    ],
    build: { outDir: directory },
  })

  await builder.buildApp()

  handle = (await import(pathToFileURL(join(directory, 'server.mjs')).href)).default
}, 60_000)

afterAll(async () => {
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

/** Submit the page's form as a browser does without JavaScript, with the field that names its action. */
async function submitNote(note: string) {
  const page = await (await handle(new Request('https://example.com/notes'))).text()
  const action = /<input type="hidden" name="(\$waypoint-action:[^"]+)"\/>/.exec(page)![1]!

  return handle(
    new Request('https://example.com/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', 'Sec-Fetch-Site': 'same-origin' },
      body: new URLSearchParams([
        [action, ''],
        ['note', note],
      ]),
    }),
  )
}

test('a page streams content that arrives after its shell', async () => {
  const html = await (await handle(new Request('https://example.com/notes'))).text()

  // The fallbacks come first, and a script later moves the content into their place.
  expect(html).toContain('<p id="report-pending">Loading report</p>')
  expect(html).toContain('<p id="stamp-pending">Stamping</p>')
  expect(html).toMatch(/<div hidden id="S:\d+"><p id="stamp">Stamped<\/p><\/div>/)
})

test('the page for an invalid native submission has all of its content in place, so it works without JavaScript', async () => {
  const response = await submitNote('')
  const html = await response.text()

  expect(response.status).toBe(422)
  expect(html).toContain('<output>Write a note.</output>')
  expect(html).toContain(`<p id="report">${'Deferred report. '.repeat(2_000)}</p>`)
  expect(html).toContain('<p id="stamp">Stamped</p>')
  expect(html).not.toMatch(/report-pending|stamp-pending/)
  expect(html).not.toMatch(/<div hidden id="S:\d+">|<!--\$\?-->|\$RC\(/)
})
