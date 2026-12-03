import type { RouteManifest } from '@reduxjs/waypoint'
import type { Browser } from 'playwright-core'

import { waypoint } from '@reduxjs/waypoint-vite'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { findPackageJSON } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createBuilder } from 'vite'

import { withWaypointServer } from '../../../../test/with-waypoint-server.ts'

export async function withFixture(
  routes: RouteManifest,
  environment: NodeJS.ProcessEnv,
  run: (origin: string) => Promise<void>,
) {
  const deployment = await mkdtemp(join(tmpdir(), 'waypoint-hydration-'))

  try {
    const root = fileURLToPath(new URL('../fixtures/', import.meta.url))
    const builder = await createBuilder({
      root,
      configFile: false,
      logLevel: 'error',
      plugins: [waypoint({ routes, store: './presentation-store.ts' })],
      build: { outDir: join(deployment, 'dist') },
    })

    await builder.buildApp()

    const runner = findPackageJSON('@reduxjs/waypoint-server', import.meta.url)
    assert.ok(runner)

    await withWaypointServer(runner, deployment, run, environment)
  } finally {
    await rm(deployment, { recursive: true, force: true, maxRetries: 3 })
  }
}

export async function withBrowserFixture(
  routes: RouteManifest,
  environment: NodeJS.ProcessEnv,
  run: (origin: string, browser: Browser) => Promise<void>,
) {
  await withFixture(routes, environment, async (origin) => {
    const browser = await chromium.launch({ channel: 'chrome' })

    try {
      await run(origin, browser)
    } finally {
      await browser.close()
    }
  })
}
