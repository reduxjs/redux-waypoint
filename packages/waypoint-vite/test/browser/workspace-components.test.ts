import type { Locator, Page } from 'playwright-core'

import type { ExpectedServerError } from '../../../../test/fixture-server-errors.ts'

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { deferred } from '../../../waypoint/test/helpers/async.ts'
import { openPage, withBuiltWorkspace } from './workspace.ts'

/** A note's Save button, optionally only once it is pressed or not. */
function saveButton(note: Locator, pressed?: boolean) {
  return note.getByRole('button', { name: 'Save note', ...(pressed !== undefined && { pressed }) })
}

function status(page: Page, text: string) {
  return page.getByRole('status').filter({ hasText: text })
}

function alert(page: Page, text: string) {
  return page.getByRole('alert').filter({ hasText: text })
}

test(
  'managed components keep their state through streaming, refreshes and navigations',
  { timeout: 120_000 },
  async (t) => {
    const expectedServerErrors: ExpectedServerError[] = [
      'Managed component "components/ProjectNote.tsx" changed Redux slice "notes" while loading for the browser. ' +
        'Only RTK Query results reach the browser from a component request, so the browser keeps its own value.',
      ['Component "components/ProjectNote.tsx" failed.', 'The project service failed to read the update (503)'],
    ]

    await withBuiltWorkspace(async (workspace) => {
      const { origin, hold } = workspace

      await t.test(
        'each occurrence streams and hydrates on its own, and a retry refreshes the page around it',
        async () => {
          const alpha = hold('alpha', 'update')
          const beta = hold('beta', 'update')
          const extra = hold('extra', 'update')

          const { page, errors, documents, componentRequests, refreshedComponents } = await openPage(workspace)
          await page.goto('/notes/alpha', { waitUntil: 'commit' })
          await page.getByRole('heading', { name: 'Project notes' }).waitFor()
          await status(page, 'Loading note for beta').waitFor()
          await Promise.all([alpha.started.promise, beta.started.promise])

          // The layout and the page both show alpha's note, and they share one loader.
          assert.equal(alpha.requests, 1)
          assert.equal(beta.requests, 1)

          alpha.succeed()
          const alphaNotes = page.getByRole('article', { name: 'Note for alpha' })
          await alphaNotes.nth(1).getByText('Update for alpha', { exact: true }).waitFor()
          await page.getByText('Notes loaded: 1', { exact: true }).waitFor()

          // Beta's note streams on its own, so it still loads.
          assert.equal(await status(page, 'Loading note for beta').isVisible(), true)

          // Each occurrence keeps its own local state.
          await saveButton(alphaNotes.first()).click()
          await saveButton(alphaNotes.first(), true).waitFor()
          assert.equal(await saveButton(alphaNotes.nth(1), false).isVisible(), true)

          // A Redux update renders both occurrences again and keeps their local state.
          await alphaNotes.nth(1).getByRole('button', { name: 'Toggle project IDs' }).click()
          await alphaNotes.first().getByRole('heading', { name: 'Note for alpha' }).waitFor()
          assert.equal(await saveButton(alphaNotes.first(), true).isVisible(), true)

          beta.fail()
          await alert(page, 'Note for beta is unavailable').waitFor()

          // The page never rendered this note. Its request runs the same loader with a fresh store.
          await page.getByRole('button', { name: 'Show another note' }).click()
          await status(page, 'Loading note for extra').waitFor()
          await extra.started.promise
          extra.succeed()

          const extraNote = page.getByRole('article', { name: 'Note for extra' })
          await extraNote.getByText('Update for extra').waitFor()

          // The independent request's notes slice cannot replace the browser's local display preference.
          await extraNote.getByRole('heading', { name: 'Note for extra' }).waitFor()
          assert.equal(extra.requests, 1)
          assert.deepEqual(componentRequests, ['{"projectId":"extra"}'])

          // Retrying beta's note refreshes the page, which runs each distinct note's loader once more.
          const refreshedAlpha = hold('alpha', 'update')
          const retriedBeta = hold('beta', 'update')
          const refreshedExtra = hold('extra', 'update')
          const historyLength = await page.evaluate<number>('history.length')
          await page.getByRole('button', { name: 'Retry note' }).click()
          await Promise.all([
            refreshedAlpha.started.promise,
            retriedBeta.started.promise,
            refreshedExtra.started.promise,
          ])

          // A Redux update during the refresh survives its commit, as does the local state.
          await page.getByRole('button', { name: 'Refreshing page…' }).waitFor()
          await alphaNotes.first().getByRole('button', { name: 'Toggle project IDs' }).click()
          await alphaNotes.first().getByRole('heading', { name: 'Project note' }).waitFor()

          refreshedAlpha.result.resolve({ status: 200, text: 'Revised note' })
          retriedBeta.succeed()
          refreshedExtra.result.resolve({ status: 200, text: 'Refreshed extra note' })

          await alphaNotes.nth(1).getByText('Revised note').waitFor()
          await page.getByRole('article', { name: 'Note for beta' }).waitFor()
          await extraNote.getByText('Refreshed extra note').waitFor()
          await saveButton(alphaNotes.first(), true).waitFor()
          await alphaNotes.first().getByRole('heading', { name: 'Project note' }).waitFor()

          assert.equal(await page.evaluate<number>('history.length'), historyLength)
          assert.equal(refreshedAlpha.requests, 1)
          assert.equal(retriedBeta.requests, 1)
          assert.equal(refreshedExtra.requests, 1)
          assert.deepEqual(componentRequests, ['{"projectId":"extra"}'])

          const extraEntry = JSON.stringify(['components/ProjectNote.tsx', '{"projectId":"extra"}'])
          assert.ok(refreshedComponents[0]?.includes(extraEntry))

          // A Flight navigation reaches the managed component that an explicit Server Component renders.
          const latest = hold('beta', 'update')
          await page.getByRole('link', { name: 'Latest note' }).click()
          await page.getByRole('heading', { name: 'Latest note' }).waitFor()
          await latest.started.promise
          latest.succeed()
          await page.getByRole('article', { name: 'Note for beta' }).getByText('Update for beta').waitFor()

          assert.equal(latest.requests, 1)
          assert.deepEqual(documents, [`GET ${origin}/notes/alpha`])
          assert.deepEqual(errors, [])
        },
      )

      await t.test(
        'a persistent layout’s notes keep their state across navigations, unless their props change',
        async () => {
          const alpha = hold('alpha', 'update')
          const beta = hold('beta', 'update')

          const { page, errors, documents } = await openPage(workspace)
          const current = page.getByRole('region', { name: 'Current project notes' })
          const pinned = page.getByRole('complementary', { name: 'Pinned note' })
          const alphaNotes = current.getByRole('article', { name: 'Note for alpha' })

          await page.goto('/notes/alpha', { waitUntil: 'commit' })
          alpha.succeed()
          beta.succeed()
          await alphaNotes.nth(1).getByText('Update for alpha', { exact: true }).waitFor()
          await pinned.getByText('Update for beta').waitFor()

          // Save the layout's alpha note and the pinned note, and put the pinned note second.
          await saveButton(alphaNotes.first()).click()
          await saveButton(alphaNotes.first(), true).waitFor()
          await saveButton(pinned).click()
          await saveButton(pinned, true).waitFor()
          await page.getByRole('button', { name: 'Pinned note first' }).click()
          await page.getByRole('button', { name: 'Pinned note first', pressed: false }).waitFor()

          const gamma = hold('gamma', 'update')
          const pinnedOnGamma = hold('beta', 'update')
          await page.getByRole('link', { name: 'Gamma notes' }).click()
          await current.getByRole('heading', { name: 'Notes for gamma' }).waitFor()
          await Promise.all([gamma.started.promise, pinnedOnGamma.started.promise])

          // The layout stayed mounted and kept its order. Its slot now has gamma's props, so it starts unsaved.
          assert.equal(await page.getByRole('button', { name: 'Pinned note first', pressed: false }).isVisible(), true)
          gamma.succeed()
          const gammaNotes = current.getByRole('article', { name: 'Note for gamma' })
          await gammaNotes.nth(1).getByText('Update for gamma', { exact: true }).waitFor()
          await saveButton(gammaNotes.first(), false).waitFor()
          assert.equal(await alphaNotes.count(), 0)

          // Leave before the pinned note's loader answers. Its request ends, and the next page runs the loader again, while
          // the pinned note keeps its state.
          const finalAlpha = hold('alpha', 'update')
          const finalBeta = hold('beta', 'update')
          await page.getByRole('link', { name: 'Alpha notes' }).click()
          await current.getByRole('heading', { name: 'Notes for alpha' }).waitFor()
          await Promise.all([finalAlpha.started.promise, finalBeta.started.promise, pinnedOnGamma.closed.promise])

          finalAlpha.succeed()
          finalBeta.succeed()
          await alphaNotes.nth(1).getByText('Update for alpha', { exact: true }).waitFor()
          await pinned.getByText('Update for beta').waitFor()
          await saveButton(pinned, true).waitFor()

          assert.equal(page.url(), `${origin}/notes/alpha`)
          assert.deepEqual(documents, [`GET ${origin}/notes/alpha`])
          for (const read of [gamma, pinnedOnGamma, finalAlpha, finalBeta]) assert.equal(read.requests, 1)
          assert.deepEqual(errors, [])
        },
      )

      await t.test(
        'a note saved as soon as the page hydrates keeps its state through the first navigation',
        async () => {
          for (const id of ['alpha', 'beta', 'gamma']) hold(id, 'update').succeed()

          const { page, errors } = await openPage(workspace)
          const pinned = page.getByRole('complementary', { name: 'Pinned note' })

          // Hold the app's scripts until the server's HTML shows the note, so the page hydrates from document frames.
          const scripts = deferred<void>()
          await page.route('**/*', async (route) => {
            if (route.request().resourceType() === 'script') await scripts.promise
            await route.continue()
          })

          try {
            await page.goto('/notes/alpha', { waitUntil: 'commit' })
            await pinned.getByRole('button', { name: 'Save note', disabled: true }).waitFor()
          } finally {
            scripts.resolve()
          }

          await saveButton(pinned).click()
          await saveButton(pinned, true).waitFor()

          await page.getByRole('link', { name: 'Gamma notes' }).click()
          await page.getByRole('article', { name: 'Note for gamma' }).nth(1).getByText('Update for gamma').waitFor()
          await saveButton(pinned, true).waitFor()

          assert.equal(page.url(), `${origin}/notes/gamma`)
          assert.deepEqual(errors, [])
        },
      )
    }, expectedServerErrors)
  },
)
