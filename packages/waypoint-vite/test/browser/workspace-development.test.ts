import type { AddressInfo } from 'node:net'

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
 * Serve the workspace app from Vite's development server. The server renders in this process, so the app's server
 * modules read the project service's origin from this process's environment. A fresh dependency cache makes Vite
 * optimize the browser's dependencies from scratch, as on a first start.
 */
async function withDevelopmentWorkspace(run: (workspace: Workspace) => Promise<void>) {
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
        environments: {
          // Waypoint generates the browser entry, so Vite finds the store's dependencies only when the first page loads
          // them. Prebundle RTK Query's React entry, as an app that uses it does, so the first page doesn't reload.
          client: { optimizeDeps: { include: ['@reduxjs/toolkit/query/react'] } },
        },
        server: { host: '127.0.0.1', port: 0 },
      })

      try {
        await server.listen()
        const { port } = server.httpServer!.address() as AddressInfo
        const browser = await chromium.launch({ channel: 'chrome' })

        try {
          await run({ origin: `http://127.0.0.1:${port}`, service, hold, browser })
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

test(
  'the development server hydrates a page with a query hook and navigates in place',
  { timeout: 120_000 },
  async () => {
    await withDevelopmentWorkspace(async (workspace) => {
      const { origin } = workspace
      const { page, errors, documents } = await openPage(workspace)

      await page.goto('/projects/alpha/summary')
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
