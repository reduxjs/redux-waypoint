import type { Page } from 'playwright-core'

import type { HoldRead } from '../../../test/project-service.ts'

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

import { deferred } from '../../../packages/waypoint/test/helpers/async.ts'
import { withProjectService } from '../../../test/project-service.ts'
import { withBuiltExample } from '../../../test/with-waypoint-server.ts'

const application = new URL('../', import.meta.url)

async function withDevServer(run: (origin: string) => Promise<void>, environment: NodeJS.ProcessEnv) {
  const vite = fileURLToPath(new URL('bin/vite.js', import.meta.resolve('vite/package.json')))
  const server = spawn(process.execPath, [vite, '--force', '--host', '127.0.0.1', '--port', '0', '--strictPort'], {
    cwd: application,
    env: { ...process.env, ...environment, NODE_ENV: 'development', NO_COLOR: '1', FORCE_COLOR: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 90_000,
  })

  await once(server, 'spawn')
  const closed = once(server, 'close')

  try {
    for await (const line of createInterface({ input: server.stdout })) {
      const origin = line.match(/Local:\s+(http:\/\/127\.0\.0\.1:\d+)/)?.[1]
      if (origin) return await run(origin)
    }

    throw new Error('Vite exited before listening')
  } finally {
    server.kill()
    await closed
  }
}

async function openPending(page: Page, origin: string, id: string) {
  const response = await page.goto(`${origin}/projects/${id}`, { waitUntil: 'commit' })
  assert.equal(response?.status(), 200)

  await page.locator('#project-pending').waitFor()
  assert.equal(await page.locator('main > h1').textContent(), 'Projects')
  assert.equal(await page.locator('#project').count(), 0)
}

async function checkReady(page: Page, id: string) {
  await page.locator('#server-content').waitFor()

  assert.equal(await page.locator('#project #server-content').textContent(), `Server detail for ${id}`)
  assert.equal(await page.locator('#selected').textContent(), `Project ${id}`)
  assert.equal(await page.locator('#update-pending').isVisible(), true)
}

async function checkProjectDocument(origin: string, hold: HoldRead) {
  const details = hold('alpha', 'detail')
  const update = hold('alpha', 'update')
  const otherDetails = hold('beta', 'detail')
  const otherUpdate = hold('beta', 'update')

  const browser = await chromium.launch({ channel: 'chrome' })

  try {
    const first = await browser.newPage()
    const second = await browser.newPage()
    const errors: string[] = []

    for (const page of [first, second]) {
      page.setDefaultTimeout(15_000)
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(`${message.text()} (${message.location().url})`)
      })
    }

    // Withhold application JS so the first route's Pending and resolved Server Component must arrive from SSR.
    const scripts = deferred<void>()

    await first.route('**/*', async (route) => {
      if (route.request().resourceType() === 'script') await scripts.promise
      await route.continue()
    })

    try {
      await openPending(first, origin, 'alpha')
      await Promise.all([details.started.promise, update.started.promise])

      details.succeed()
      await checkReady(first, 'alpha')

      assert.equal(await first.locator('#increment').isDisabled(), true)
      assert.equal(
        await first.getByRole('link', { name: 'View related project' }).getAttribute('href'),
        '/projects/gamma',
      )
    } finally {
      scripts.resolve()
    }

    await openPending(second, origin, 'beta')
    await Promise.all([otherDetails.started.promise, otherUpdate.started.promise])

    await first.locator('#increment:enabled').click()
    await first.locator('#selected').filter({ hasText: 'Local alpha' }).waitFor()

    assert.equal(await first.locator('#update-pending').isVisible(), true)

    otherDetails.succeed()
    await checkReady(second, 'beta')

    update.succeed()
    await first.locator('#deferred').filter({ hasText: 'Update for alpha' }).waitFor()

    assert.equal(await first.locator('#selected').textContent(), 'Local alpha')
    assert.equal(await second.locator('#update-pending').isVisible(), true)

    otherUpdate.succeed()
    await second.locator('#selected').filter({ hasText: 'Updated beta' }).waitFor()
    assert.equal(await first.locator('#selected').textContent(), 'Local alpha')

    for (const [field, read] of Object.entries({ details, update, otherDetails, otherUpdate })) {
      assert.equal(read.requests, 1, field)
    }

    const unavailable = hold('archived', 'detail')
    const hidden = hold('archived', 'update')

    await openPending(second, origin, 'archived')
    unavailable.fail()
    await second.locator('#project-error').waitFor()

    assert.equal(await second.locator('#project-error').textContent(), 'Project unavailable')
    assert.equal(await second.locator('main > h1').textContent(), 'Projects')

    hidden.succeed()

    const [navigation] = await Promise.all([
      second.waitForResponse((response) => response.request().headers().accept === 'text/x-component'),
      second.getByRole('link', { name: 'Beta', exact: true }).click(),
    ])

    assert.equal(navigation.headers()['content-type'], 'text/x-component')
    await second.locator('#server-content').filter({ hasText: 'Server detail for beta' }).waitFor()
    assert.equal(second.url(), origin + '/projects/beta')
    const note = hold('beta', 'update')

    await second.getByRole('link', { name: 'Latest note' }).click()
    await second.getByRole('heading', { name: 'Latest note' }).waitFor()
    await note.started.promise

    note.succeed()
    await second.getByRole('article', { name: 'Note for beta' }).getByText('Update for beta').waitFor()

    assert.equal(note.requests, 1)

    const ordinary = hold('alpha', 'update')
    const pinned = hold('beta', 'update')

    await second.getByRole('link', { name: 'All project notes' }).click()
    await second.getByRole('heading', { name: 'Notes for alpha' }).waitFor()
    await second.getByRole('status').filter({ hasText: 'Loading note for alpha' }).nth(1).waitFor()
    await Promise.all([ordinary.started.promise, pinned.started.promise])

    ordinary.succeed()
    pinned.succeed()

    await second.getByRole('article', { name: 'Note for alpha' }).nth(1).getByText('Update for alpha').waitFor()
    await second.getByRole('complementary', { name: 'Pinned note' }).getByText('Update for beta').waitFor()

    assert.equal(ordinary.requests, 1)
    assert.equal(pinned.requests, 1)
    assert.deepEqual(errors, [])
  } finally {
    await browser.close()
  }
}

for (const mode of ['production', 'development'] as const) {
  test(
    `${mode} streams nested routes and hydrates the project before its deferred update`,
    { timeout: 90_000 },
    async () => {
      await withProjectService((service, hold) => {
        const environment = { PROJECT_SERVICE_ORIGIN: service }
        const check = (origin: string) => checkProjectDocument(origin, hold)

        return mode === 'production'
          ? withBuiltExample(application, check, environment)
          : withDevServer(check, environment)
      })
    },
  )
}
