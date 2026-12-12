import type { AddressInfo } from 'node:net'
import type { HotPayload, ViteDevServer } from 'vite'

import type { Workspace } from './workspace.ts'

import assert from 'node:assert/strict'
import { appendFile, cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createLogger, createServer } from 'vite'

import { withProjectService } from '../../../../test/project-service.ts'
import { holdPage, hydrated, openPage, showing, workspacePlugins, workspaceRoot } from './workspace.ts'

/**
 * Serve the workspace app from Vite's development server, with no dependency configuration of its own. The server
 * renders in this process, so the app's server modules read the project service's origin from this process's
 * environment. A fresh dependency cache makes Vite optimize the browser's dependencies from scratch, as on a first
 * start.
 */
async function withDevelopmentWorkspace(run: (workspace: Workspace, server: ViteDevServer) => Promise<void>) {
  // Each server watches its own source so tests can edit modules while other fixtures are running.
  const artifacts = fileURLToPath(new URL('../../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  const root = await mkdtemp(join(artifacts, 'workspace-dev-'))

  try {
    await cp(workspaceRoot, root, { recursive: true })
    await withProjectService(async (service, hold) => {
      process.env.PROJECT_SERVICE_ORIGIN = service

      const logger = createLogger('error')
      const { error: report } = logger

      // Replacing the held refresh disconnects its browser request before Vite finishes serving it.
      logger.error = (message, options) => {
        const error = options?.error
        if (
          error instanceof Error &&
          'code' in error &&
          error.code === 'ECONNRESET' &&
          error.message === 'aborted' &&
          error.stack?.includes('abortIncoming (node:_http_server:') &&
          message.includes('Internal server error: aborted')
        )
          return

        report(message, options)
      }

      const server = await createServer({
        root,
        configFile: false,
        customLogger: logger,
        cacheDir: join(root, 'node_modules/.vite'),
        plugins: [workspacePlugins()],
        server: { host: '127.0.0.1', port: 0 },
      })

      try {
        await server.listen()
        const { port } = server.httpServer!.address() as AddressInfo
        const browser = await chromium.launch({ channel: 'chrome' })

        try {
          await run({ origin: `http://127.0.0.1:${port}`, service, hold, browser }, server)
        } finally {
          await browser.close()
        }
      } finally {
        await server.close()
        delete process.env.PROJECT_SERVICE_ORIGIN
      }
    })
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
}

/** Change the name the project loader reads in this server's copy of the fixture. */
async function editProjectName(server: ViteDevServer, prefix: string) {
  const source = await readFile(join(workspaceRoot, 'projects.server.ts'), 'utf8')
  await writeFile(join(server.config.root, 'projects.server.ts'), source.replace('Project ${id}', prefix + ' ${id}'))
}

/** Under load, the first page can wait a while for Vite to prebundle the browser's dependencies into an empty cache. */
const firstLoad = { timeout: 60_000 }

/**
 * Record each full reload that the development server sends to the browser. Vite reloads every page when it finds a
 * dependency to prebundle after a page has started loading it.
 */
function recordFullReloads(server: ViteDevServer) {
  const reloads: string[] = []
  const { hot } = server.environments.client
  const sendPayload: (payload: HotPayload) => void = hot.send.bind(hot)
  const sendEvent: (event: string, data?: unknown) => void = hot.send.bind(hot)

  hot.send = (payload: HotPayload | string, data?: unknown) => {
    if (typeof payload === 'string') return sendEvent(payload, data)

    if (payload.type === 'full-reload') reloads.push(payload.path ?? '*')
    sendPayload(payload)
  }

  return reloads
}

test(
  'the development server prebundles what the store imports before the first page loads it',
  { timeout: 120_000 },
  async () => {
    await withDevelopmentWorkspace(async (workspace, server) => {
      const reloads = recordFullReloads(server)
      const { page, errors, documents } = await openPage(workspace)
      await page.goto('/projects/alpha/summary', firstLoad)
      await hydrated(page)

      // The store imports the RTK Query API whose hook renders this. A second copy of React would break the hook.
      await showing(page, '#summary-hook', 'Query hook: 3 open tasks').waitFor()

      assert.deepEqual(reloads, [])
      assert.deepEqual(documents, [`GET ${workspace.origin}/projects/alpha/summary`])
      assert.deepEqual(errors, [])
    })
  },
)

test('an edit during client navigation refreshes the destination after it commits', { timeout: 120_000 }, async () => {
  await withDevelopmentWorkspace(async (workspace, server) => {
    const { origin } = workspace
    const record = await openPage(workspace)
    const { page, errors, documents } = record
    const connected = page.waitForEvent('websocket')

    await page.goto('/projects/alpha/summary', firstLoad)
    await hydrated(page)

    // The layout's query hook loads in the browser, and the page's hook reads the entry the document sent.
    await showing(page, '#pinned-summary', 'Pinned: 3 open tasks').waitFor()
    await showing(page, '#summary-hook', 'Query hook: 3 open tasks').waitFor()

    // A reload would drop this mark along with the rest of the page's JavaScript state.
    await page.evaluate('globalThis.sameDocument = true')

    const navigation = await holdPage(page, 'navigation')
    await page.getByRole('link', { name: 'Beta summary' }).click()
    await navigation.rendered

    // Keep the destination rendered with the old code in transit until the browser receives the edit.
    const socket = await connected
    const update = socket.waitForEvent('framereceived', ({ payload }) => String(payload).includes('"rsc:update"'))
    await editProjectName(server, 'Updated')
    await update
    assert.equal(page.url(), `${origin}/projects/alpha/summary`)
    navigation.release()

    await showing(page, '#project-name', 'Updated beta').waitFor()
    assert.equal(record.refreshes, 1)
    await page.getByRole('heading', { name: 'Project beta' }).waitFor()
    await showing(page, '#summary-hook', 'Query hook: 3 open tasks').waitFor()

    assert.equal(await page.evaluate('globalThis.sameDocument'), true)
    assert.equal(page.url(), `${origin}/projects/beta/summary`)
    assert.deepEqual(documents, [`GET ${origin}/projects/alpha/summary`])
    assert.deepEqual(errors, [])
  })
})

test(
  'a server-only edit updates the current page and preserves client state and form drafts',
  { timeout: 120_000 },
  async () => {
    await withDevelopmentWorkspace(async (workspace, server) => {
      const record = await openPage(workspace, { user: 'ada' })
      const { page } = record
      const path = '/projects/alpha/members'
      await page.goto(path, firstLoad)
      await hydrated(page)
      await showing(page, '#project-name', 'Project alpha').waitFor()
      await showing(page, '#pinned-summary', 'Pinned: 3 open tasks').waitFor()

      const compared = page.getByRole('button', { name: 'beta', exact: true })
      await compared.click()
      const draft = page.getByLabel('New name')
      await draft.fill('Unsaved project name')

      await editProjectName(server, 'Updated')
      await showing(page, '#project-name', 'Updated alpha').waitFor()

      // Hold the next render open. Saving again must start a fresh render that can commit the latest edit.
      const members = workspace.hold('alpha', 'members')
      const refreshStarted = () => page.waitForRequest((request) => request.headers()['x-waypoint-revalidate'] === '1')
      await Promise.all([refreshStarted(), appendFile(join(server.config.root, 'middleware.server.ts'), '\n')])
      await Promise.all([refreshStarted(), editProjectName(server, 'Revised')])
      members.succeed()
      await showing(page, '#project-name', 'Revised alpha').waitFor()

      assert.equal(await compared.getAttribute('aria-pressed'), 'true')
      assert.equal(await draft.inputValue(), 'Unsaved project name')
      // The pinned query lives only in the browser's Redux store. Its mounted hook keeps the cached entry.
      assert.deepEqual(
        record.serviceRequests.filter((request) => request === '/projects/pinned/summary'),
        ['/projects/pinned/summary'],
      )
      assert.deepEqual(record.documents, [`GET ${workspace.origin}${path}`])
      assert.equal(record.refreshes, 3)
      assert.deepEqual(record.errors, [])
    })
  },
)

test(
  'the development server loads new caller props and renders selector-only children locally',
  { timeout: 120_000 },
  async () => {
    await withDevelopmentWorkspace(async (workspace) => {
      workspace.hold('alpha', 'members').succeed()
      workspace.hold('beta', 'members').succeed()
      const { page, componentRequests, errors } = await openPage(workspace, { user: 'ada' })
      await page.goto('/projects/alpha/members', firstLoad)
      await hydrated(page)

      const comparison = page.getByRole('region', { name: 'Comparison' })
      for (const project of ['beta', 'alpha']) {
        await comparison.getByRole('button', { name: project }).click()
        await comparison.getByText(`${project} has 2 members`).waitFor()
      }

      // The MemberCount selector reads the delivered query without a separate request.
      assert.deepEqual(componentRequests, ['{"projectId":"beta"}', '{"projectId":"alpha"}'])
      assert.deepEqual(errors, [])
    })
  },
)
