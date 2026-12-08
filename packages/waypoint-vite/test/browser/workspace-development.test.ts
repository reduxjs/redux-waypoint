import type { AddressInfo } from 'node:net'
import type { HotPayload, ViteDevServer } from 'vite'

import type { Workspace } from './workspace.ts'

import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

import { withProjectService } from '../../../../test/project-service.ts'
import { hydrated, openPage, showing, workspacePlugins, workspaceRoot } from './workspace.ts'

/**
 * Serve the workspace app from Vite's development server, with no dependency configuration of its own. The server
 * renders in this process, so the app's server modules read the project service's origin from this process's
 * environment. A fresh dependency cache makes Vite optimize the browser's dependencies from scratch, as on a first
 * start.
 */
async function withDevelopmentWorkspace(run: (workspace: Workspace, server: ViteDevServer) => Promise<void>) {
  const cacheDir = await mkdtemp(join(tmpdir(), 'waypoint-workspace-deps-'))

  try {
    await withProjectService(async (service, hold) => {
      process.env.PROJECT_SERVICE_ORIGIN = service

      const server = await createServer({
        root: workspaceRoot,
        configFile: false,
        logLevel: 'error',
        cacheDir,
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
    await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 })
  }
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

test(
  'the development server hydrates a page with a query hook and navigates in place',
  { timeout: 120_000 },
  async () => {
    await withDevelopmentWorkspace(async (workspace) => {
      const { origin } = workspace
      const { page, errors, documents } = await openPage(workspace)

      await page.goto('/projects/alpha/summary', firstLoad)
      await hydrated(page)

      // The layout's query hook loads in the browser, and the page's hook reads the entry the document sent.
      await showing(page, '#pinned-summary', 'Pinned: 3 open tasks').waitFor()
      await showing(page, '#summary-hook', 'Query hook: 3 open tasks').waitFor()

      // A reload would drop this mark along with the rest of the page's JavaScript state.
      await page.evaluate('globalThis.sameDocument = true')

      await page.getByRole('link', { name: 'Beta summary' }).click()
      await page.getByRole('heading', { name: 'Project beta' }).waitFor()
      await showing(page, '#summary-hook', 'Query hook: 3 open tasks').waitFor()

      assert.equal(await page.evaluate('globalThis.sameDocument'), true)
      assert.equal(page.url(), `${origin}/projects/beta/summary`)
      assert.deepEqual(documents, [`GET ${origin}/projects/alpha/summary`])
      assert.deepEqual(errors, [])
    })
  },
)
