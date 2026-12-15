import type { Page } from 'playwright-core'

import type { Workspace } from './workspace.ts'

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { deferred } from '../../../waypoint/test/helpers/async.ts'
import { holdAction, holdPage, hydrated, openPage, withBuiltWorkspace } from './workspace.ts'

/**
 * Chrome logs an invalid answer's 422 status and a connection the test cuts. Neither is an error in the page.
 */
const expectedErrors = [/status of 422/, /net::ERR_CONNECTION_RESET/]

/** Record callbacks across in-place navigation, including after the submitting form unmounts. */
function recordResults(page: Page) {
  return page.addInitScript(`
    window.formResults = []
    window.observeFormResult = result => { window.formResults.push(result) }
  `)
}

function results(page: Page) {
  return page.evaluate('window.formResults.map(({ field, ...answer }) => answer)')
}

/** Open a project and wait until the app hydrates, so its forms submit through Waypoint. */
async function openProject(workspace: Workspace, id: string) {
  const record = await openPage(workspace, { expectedErrors })
  await recordResults(record.page)
  await record.page.goto(`/projects/${id}`)
  await hydrated(record.page)

  return record
}

/**
 * Mark the project's element, so a test can tell whether React kept it or replaced it. These tests compile without DOM
 * types, so the script is a string.
 */
function markProject(page: Page) {
  return page.evaluate(`document.getElementById('project').setAttribute('data-marked', '')`)
}

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

function focusedField(page: Page) {
  return page.evaluate<string>('document.activeElement.name')
}

function text(page: Page, selector: string) {
  return page.locator(selector).textContent()
}

function waitForText(page: Page, selector: string, value: string) {
  return page.locator(selector, { hasText: value }).waitFor()
}

async function draftResult(page: Page) {
  const contents = await text(page, '#draft-result')
  assert.ok(contents)

  return JSON.parse(contents)
}

async function rename(page: Page, name: string) {
  await page.getByLabel('New name').fill(name)
  await button(page, 'Rename').click()
}

async function logProgress(page: Page, entry: string) {
  await page.getByLabel('Progress').fill(entry)
  await button(page, 'Log progress').click()
}

function actionAnswered(page: Page, name: string) {
  return page.waitForResponse(
    (response) => response.request().headers()['x-waypoint-action']?.endsWith(`:${name}`) === true,
  )
}

test('a hydrated Form calls its route action and refreshes the page', { timeout: 120_000 }, async (t) => {
  await withBuiltWorkspace(async (workspace) => {
    const { origin } = workspace

    await t.test('the form stays pending until its refresh commits the result with the new data', async () => {
      const record = await openProject(workspace, 'pending')
      const { page } = record

      const renaming = await holdAction(page, 'rename')
      const refresh = await holdPage(page, 'refresh')
      await rename(page, '  Apollo ')
      await renaming.arrived

      // React reports the form as pending while the request runs.
      await button(page, 'Renaming…').waitFor()
      assert.equal(await text(page, '#project-name'), 'Project pending')

      // The answer has arrived, but the form stays pending until the page shows the change.
      renaming.release()
      await refresh.rendered
      assert.equal(await button(page, 'Renaming…').isVisible(), true)
      assert.deepEqual(await results(page), [])
      assert.equal(await text(page, '#rename-result'), '')
      assert.equal(await text(page, '#project-name'), 'Project pending')

      // The result and the trimmed name commit together.
      refresh.release()
      await waitForText(page, '#rename-result', 'Renamed to Apollo')
      assert.equal(await text(page, '#project-name'), 'Apollo')

      assert.deepEqual(record.documents, [`GET ${origin}/projects/pending`])
      assert.equal(record.actions, 1)
      assert.equal(record.refreshes, 1)
      assert.deepEqual(record.errors, [])
    })

    await t.test(
      'an invalid answer keeps the sent name after React resets the form, until a later success',
      async () => {
        const record = await openProject(workspace, 'invalid')
        const { page } = record
        const nameField = page.getByLabel('New name')

        const tooLong = 'Apollo'.repeat(8)
        await nameField.fill(tooLong)
        await page.keyboard.press('Enter')
        await waitForText(page, '#rename-result', 'Use at most 40 characters.')

        // React reset the form, and the field's default is the name the action preserved.
        assert.equal(await nameField.inputValue(), tooLong)
        assert.equal(await nameField.getAttribute('aria-describedby'), 'rename-result')
        assert.deepEqual(await page.evaluate("window.formResults[0].field('name')"), {
          value: tooLong,
          values: [tooLong],
          error: 'Use at most 40 characters.',
        })
        assert.equal(await focusedField(page), 'name')
        assert.equal(await text(page, '#project-name'), 'Project invalid')
        assert.equal(record.refreshes, 0)

        await page.keyboard.press('ControlOrMeta+a')
        await page.keyboard.type('Apollo')
        await page.keyboard.press('Enter')
        await waitForText(page, '#rename-result', 'Renamed to Apollo')

        assert.equal(await text(page, '#project-name'), 'Apollo')
        assert.equal(await nameField.inputValue(), '')
        assert.equal(await nameField.getAttribute('aria-invalid'), 'false')
        assert.equal(await nameField.getAttribute('aria-describedby'), null)
        assert.equal(await focusedField(page), 'name')

        await page.keyboard.type('Orion')
        await page.keyboard.press('Enter')
        await waitForText(page, '#rename-result', 'Renamed to Orion')
        assert.deepEqual(await results(page), [
          {
            status: 'invalid',
            issues: [{ message: 'Use at most 40 characters.', path: ['name'] }],
            values: { name: tooLong },
          },
          { status: 'success', data: { name: 'Apollo' } },
          { status: 'success', data: { name: 'Orion' } },
        ])
        assert.equal(await focusedField(page), 'name')
        assert.equal(record.actions, 3)
        assert.equal(record.submissions, 0)
        assert.deepEqual(record.errors, [])
      },
    )

    await t.test('switching actions clears raw and field results even after switching back', async () => {
      const record = await openProject(workspace, 'switch-form')
      const { page } = record
      const name = page.getByLabel('Draft name')
      const entry = page.getByLabel('Draft entry')

      await name.fill('   ')
      await entry.fill('Not preserved by rename')
      await button(page, 'Submit draft').click()
      await waitForText(page, '#draft-result', 'Enter a name.')

      const invalid = {
        result: { status: 'invalid', issues: [{ path: ['name'], message: 'Enter a name.' }], values: { name: '   ' } },
        name: { value: '   ', values: ['   '], error: 'Enter a name.' },
        entry: { values: [] },
      }
      assert.deepEqual(await draftResult(page), invalid)

      // A refresh replaces the callable but keeps the registered action and page visit.
      await button(page, 'Refresh page').click()
      await page.locator('#draft-result[data-rebound="true"]').waitFor()
      assert.deepEqual(await draftResult(page), invalid)
      assert.equal(await name.inputValue(), '   ')

      await button(page, 'Switch to logging').click()
      assert.deepEqual(await draftResult(page), { result: null })
      assert.equal(await name.inputValue(), '')
      await button(page, 'Switch to rename').click()
      assert.deepEqual(await draftResult(page), { result: null })

      await button(page, 'Switch to logging').click()
      await name.fill('Not preserved by logging')
      await entry.fill(' ')
      await button(page, 'Submit draft').click()
      await waitForText(page, '#draft-result', 'Describe the progress.')
      assert.deepEqual(await draftResult(page), {
        result: {
          status: 'invalid',
          issues: [{ path: ['entry'], message: 'Describe the progress.' }],
          values: { entry: ' ' },
        },
        name: { values: [] },
        entry: { value: ' ', values: [' '], error: 'Describe the progress.' },
      })
      assert.equal(await name.inputValue(), '')
      assert.equal(await entry.inputValue(), ' ')
      assert.deepEqual(record.errors, [])
    })

    for (const switchBack of [false, true]) {
      const destination = switchBack ? 'switching back to the original action' : 'switching to a different action'
      await t.test(`a late answer cannot reset a draft after ${destination}`, async () => {
        const record = await openProject(workspace, switchBack ? 'switch-back' : 'switch-pending')
        const { page } = record
        const renaming = await holdAction(page, 'rename')
        await page.getByLabel('Draft name').fill('   ')
        await button(page, 'Submit draft').click()
        await renaming.arrived
        await button(page, 'Switch to logging').click()
        if (switchBack) await button(page, 'Switch to rename').click()

        const draft = page.getByLabel(switchBack ? 'Draft name' : 'Draft entry')
        await draft.fill('Keep editing')
        // A second submission still belongs to the same pending form and must be ignored.
        if (switchBack) await button(page, 'Submitting draft…').click()
        await draft.focus()

        renaming.release()
        await button(page, 'Submit draft').waitFor()

        assert.deepEqual(await draftResult(page), { result: null })
        assert.equal(await draft.inputValue(), 'Keep editing')
        assert.equal(await focusedField(page), switchBack ? 'name' : 'entry')
        assert.equal(record.actions, 1)
        assert.deepEqual(await results(page), [
          { status: 'invalid', issues: [{ path: ['name'], message: 'Enter a name.' }], values: { name: '   ' } },
        ])
        assert.equal(await page.evaluate("window.formResults[0].field('name').error"), 'Enter a name.')

        await button(page, 'Reset draft').click()
        assert.equal(await draft.inputValue(), '')
        assert.deepEqual(record.errors, [])
      })
    }

    await t.test('moving focus to another form while the action is pending leaves it there', async () => {
      const { page } = await openProject(workspace, 'focus')
      const renaming = await holdAction(page, 'rename')
      await rename(page, 'Apollo')
      await renaming.arrived
      const progress = page.getByLabel('Progress')
      await progress.focus()

      renaming.release()
      await waitForText(page, '#rename-result', 'Renamed to Apollo')
      assert.equal(await focusedField(page), 'entry')
    })

    await t.test(
      'a rename answered while a navigation loads stays pending through it and the refresh after it',
      async () => {
        const record = await openProject(workspace, 'navigating')
        const { page } = record
        await markProject(page)

        // The root layout's pinned summary is a query that only the browser makes.
        const pinned = page.locator('#pinned-summary')
        await pinned.filter({ hasText: /open tasks$/ }).waitFor()
        const pinnedSummary = await pinned.textContent()

        const renaming = await holdAction(page, 'rename')
        await rename(page, 'Apollo')
        await renaming.arrived

        // The server renders the activity page before the rename reaches it.
        const navigation = await holdPage(page, 'navigation')
        await page.getByRole('link', { name: 'Activity' }).click()
        await navigation.rendered

        const answered = actionAnswered(page, 'rename')
        renaming.release()
        await answered

        // The navigation that the user chose keeps loading, and the form stays pending.
        assert.equal(await page.getByRole('heading', { name: 'Activity' }).count(), 0)
        assert.equal(await button(page, 'Renaming…').isVisible(), true)

        // The destination commits with the name the server read before the rename, then refreshes. While that refresh
        // loads, the destination and the persistent layout are on screen, and the form is still pending.
        const refresh = await holdPage(page, 'refresh')
        navigation.release()
        await page.waitForURL(`${origin}/projects/navigating/activity`)
        await refresh.rendered
        assert.equal(await page.getByRole('heading', { name: 'Activity' }).isVisible(), true)
        assert.equal(await page.locator('#project-name').isVisible(), true)
        assert.equal(await text(page, '#project-name'), 'Project navigating')
        assert.equal(await pinned.isVisible(), true)
        assert.equal(await button(page, 'Renaming…').isVisible(), true)

        assert.equal(await page.locator('#project h1:focus').count(), 1)
        refresh.release()
        await waitForText(page, '#project-name', 'Apollo')
        await button(page, 'Rename').waitFor()

        // The answer belongs to the visit that submitted it, so the new page doesn't show it. React kept the project's
        // element, and the layout's query kept its result.
        assert.equal(await text(page, '#rename-result'), '')
        assert.equal(await page.getByRole('heading', { name: 'Activity' }).count(), 1)
        assert.equal(await page.locator('#project[data-marked]').count(), 1)
        assert.equal(await page.locator('#project h1:focus').count(), 1)
        assert.equal(await pinned.textContent(), pinnedSummary)
        assert.equal(record.refreshes, 1)
        assert.deepEqual(record.documents, [`GET ${origin}/projects/navigating`])
        assert.deepEqual(record.errors, [])
      },
    )

    await t.test('an answer received after its form unmounts leaves focus on the destination', async () => {
      const { page } = await openProject(workspace, 'focus-away')
      const renaming = await holdAction(page, 'rename')
      await rename(page, 'Apollo')
      await renaming.arrived

      await button(page, 'Archive').click()
      await page.getByRole('heading', { name: 'Archived projects' }).waitFor()
      assert.equal(await page.getByLabel('New name').count(), 0)

      await button(page, 'Reload pinned').focus()
      const refresh = await holdPage(page, 'refresh')
      renaming.release()
      await refresh.rendered
      refresh.release()
      await button(page, 'Refresh page').waitFor()
      await page.waitForFunction('window.formResults.length === 2')
      assert.deepEqual(await results(page), [
        { status: 'redirect', location: new URL('/archived', origin).href },
        { status: 'success', data: { name: 'Apollo' } },
      ])
      assert.equal(await page.evaluate('document.activeElement.textContent'), 'Reload pinned')
    })

    await t.test('a navigation during a rename’s refresh replaces the refresh and shows the new name', async () => {
      const record = await openProject(workspace, 'leaving')
      const { page } = record
      await markProject(page)

      const refresh = await holdPage(page, 'refresh')
      await rename(page, 'Apollo')
      await refresh.rendered
      assert.equal(await button(page, 'Renaming…').isVisible(), true)

      // The server renders the activity page after the rename, so the navigation can answer the form instead.
      const navigation = await holdPage(page, 'navigation')
      await page.getByRole('link', { name: 'Activity' }).click()
      assert.equal(await refresh.delivered, false)
      refresh.release()
      await navigation.rendered
      assert.equal(await button(page, 'Renaming…').isVisible(), true)

      navigation.release()
      await page.getByRole('heading', { name: 'Activity' }).waitFor()
      assert.equal(await page.locator('#project-name').isVisible(), true)
      assert.equal(await text(page, '#project-name'), 'Apollo')
      await button(page, 'Rename').waitFor()

      // The answer belongs to the visit that submitted it. React kept the project's element.
      assert.equal(await text(page, '#rename-result'), '')
      assert.equal(await page.locator('#project[data-marked]').count(), 1)
      assert.equal(record.refreshes, 1)
      assert.deepEqual(record.documents, [`GET ${origin}/projects/leaving`])
      assert.deepEqual(record.errors, [])
    })

    await t.test(
      'a status change answered during a rename’s refresh keeps both forms pending until its own',
      async () => {
        const record = await openProject(workspace, 'overlapping')
        const { page } = record

        const renaming = await holdAction(page, 'rename')
        const pausing = await holdAction(page, 'setStatus')
        await rename(page, 'Apollo')
        await button(page, 'Pause').click()
        await Promise.all([renaming.arrived, pausing.arrived])

        // The rename's refresh renders before the status changes.
        const firstRefresh = await holdPage(page, 'refresh')
        renaming.release()
        await firstRefresh.rendered

        const paused = actionAnswered(page, 'setStatus')
        pausing.release()
        await paused

        // The first refresh still commits, since it's newer than the page, but it can't answer the status change.
        const secondRefresh = await holdPage(page, 'refresh')
        firstRefresh.release()
        await waitForText(page, '#project-name', 'Apollo')
        assert.equal(await text(page, '#project-status'), 'Status: active')
        assert.equal(await button(page, 'Saving…').count(), 2)

        // React shows both forms' answers once neither action is pending.
        await secondRefresh.rendered
        secondRefresh.release()
        await waitForText(page, '#status-result', 'Marked paused')
        assert.equal(await text(page, '#rename-result'), 'Renamed to Apollo')
        assert.equal(await text(page, '#project-status'), 'Status: paused')
        assert.equal(record.actions, 2)
        assert.equal(record.refreshes, 2)
        assert.deepEqual(record.errors, [])
      },
    )

    await t.test('callback work and errors do not keep a Form pending or replace its answer', async () => {
      const record = await openPage(workspace, { expectedErrors: [/status of 403/] })
      const { page } = record
      await recordResults(page)
      await page.goto('/projects/callback')
      await hydrated(page)
      await page.evaluate(`
        window.observeFormResult = async result => {
          window.formResults.push(result)
          if (result.status === 'success') await new Promise(resolve => { window.finishCallback = resolve })
          else throw new Error('Callback failed')
        }
      `)

      await rename(page, 'Apollo')
      await waitForText(page, '#rename-result', 'Renamed to Apollo')
      assert.equal(await page.getByLabel('New name').inputValue(), '')

      const denied = await holdAction(page, 'rename', (route) => route.fulfill({ status: 403 }))
      denied.release()
      const error = page.waitForEvent('pageerror')
      await rename(page, 'Orion')
      await waitForText(page, '#rename-result', 'Failed with status 403.')
      assert.equal((await error).message, 'Callback failed')
      await page.evaluate('window.finishCallback()')
      assert.deepEqual(await results(page), [
        { status: 'success', data: { name: 'Apollo' } },
        { status: 'failed', code: 403 },
      ])
      assert.equal(record.actions, 2)
      assert.equal(record.refreshes, 1)
    })

    await t.test('a lost answer is unanswered, and the Form neither retries nor refreshes', async () => {
      const record = await openProject(workspace, 'lost')
      const { page } = record

      // The server renames the project, but the connection drops before the browser reads the answer.
      const renaming = await holdAction(page, 'rename', async (route) => {
        await route.fetch()
        await route.abort('connectionreset')
      })
      renaming.release()
      await rename(page, 'Apollo')

      await waitForText(page, '#rename-result', 'No answer arrived.')
      assert.deepEqual(await results(page), [{ status: 'unanswered' }])
      assert.equal(await text(page, '#project-name'), 'Project lost')
      assert.equal(record.actions, 1)
      assert.equal(record.refreshes, 0)

      // The rename happened anyway, so the next refresh shows it.
      await button(page, 'Refresh page').click()
      await waitForText(page, '#project-name', 'Apollo')
      assert.equal(record.actions, 1)
      assert.deepEqual(record.errors, [])
    })

    await t.test('a second Form runs its own action, which its submit button’s name and value choose', async () => {
      const record = await openProject(workspace, 'status')
      const { page } = record

      await button(page, 'Pause').click()
      await waitForText(page, '#status-result', 'Marked paused')
      assert.equal(await text(page, '#project-status'), 'Status: paused')
      assert.equal(await page.evaluate('document.activeElement.value'), 'paused')

      await rename(page, 'Apollo')
      await waitForText(page, '#rename-result', 'Renamed to Apollo')

      // Each Form shows only its own answer.
      assert.equal(await text(page, '#status-result'), 'Marked paused')
      assert.equal(record.actions, 2)
      assert.equal(record.submissions, 0)
      assert.deepEqual(record.errors, [])
    })

    await t.test('a removed submit button does not transfer focus to another button of the same name', async () => {
      const { page } = await openProject(workspace, 'focus-removed')
      await button(page, 'Mark active').click()
      await waitForText(page, '#status-result', 'Marked active')

      assert.equal(await button(page, 'Mark active').count(), 0)
      assert.equal(await button(page, 'Pause').isVisible(), true)
      assert.equal(await page.evaluate('document.activeElement === document.body'), true)
    })

    await t.test('an action that declines the refresh shows its answer, and a rename still refreshes', async () => {
      const record = await openProject(workspace, 'progress')
      const { page } = record
      const progressField = page.getByLabel('Progress')
      await markProject(page)

      await logProgress(page, '   ')
      await waitForText(page, '#progress-result', 'Describe the progress.')
      assert.equal(await progressField.inputValue(), '   ')

      // The form is pending until the answer arrives, then shows the entry that the server trimmed and logged.
      const logging = await holdAction(page, 'logProgress')
      await logProgress(page, '  Wrote the brief  ')
      await logging.arrived
      await button(page, 'Logging…').waitFor()

      logging.release()
      await waitForText(page, '#progress-result', 'Logged “Wrote the brief”')
      await button(page, 'Log progress').waitFor()

      // React reset the field, and the page, which nothing refreshed, still shows what it read before.
      assert.equal(await progressField.inputValue(), '')
      assert.equal(await text(page, '#project-progress'), 'Latest progress: none')
      assert.equal(record.actions, 2)
      assert.equal(record.refreshes, 0)

      // The rename's refresh reads the logged progress too.
      await rename(page, 'Apollo')
      await waitForText(page, '#rename-result', 'Renamed to Apollo')
      assert.equal(await text(page, '#project-name'), 'Apollo')
      assert.equal(await text(page, '#project-progress'), 'Latest progress: Wrote the brief')
      assert.equal(record.actions, 3)
      assert.equal(record.refreshes, 1)

      // Neither action loaded a document or replaced the project's element.
      assert.equal(await page.locator('#project[data-marked]').count(), 1)
      assert.deepEqual(record.documents, [`GET ${origin}/projects/progress`])
      assert.deepEqual(record.errors, [])
    })

    await t.test('an action that declines the refresh still refreshes nothing when no answer arrives', async () => {
      const record = await openProject(workspace, 'lost-progress')
      const { page } = record

      // The browser can't tell whether the action ran, so nothing refreshes.
      const aborting = await holdAction(page, 'logProgress', (route) => route.abort('connectionreset'))
      aborting.release()
      await logProgress(page, 'Never sent')

      await waitForText(page, '#progress-result', 'No answer arrived.')
      assert.equal(await page.getByLabel('Progress').inputValue(), '')
      assert.equal(record.actions, 1)
      assert.equal(record.refreshes, 0)
      assert.deepEqual(record.errors, [])
    })

    await t.test('an action that declines the refresh refreshes when its answer’s body is cut short', async () => {
      const record = await openProject(workspace, 'cut-progress')
      const { page } = record

      // The server logs this entry, but the browser never receives the whole answer.
      const cutting = await holdAction(page, 'logProgress', async (route) => {
        const response = await route.fetch()
        await route.fulfill({ response, body: '{"data":' })
      })
      await logProgress(page, 'Cut short')
      await cutting.arrived
      await button(page, 'Logging…').waitFor()

      // The page can't show a result it didn't get, so it refreshes and shows the logged entry.
      cutting.release()
      await waitForText(page, '#project-progress', 'Latest progress: Cut short')
      await button(page, 'Log progress').waitFor()

      assert.equal(await text(page, '#progress-result'), 'No answer arrived.')
      assert.equal(await page.getByLabel('Progress').inputValue(), '')
      assert.equal(record.actions, 1)
      assert.equal(record.refreshes, 1)
      assert.deepEqual(record.errors, [])
    })

    await t.test('an action that declines the refresh waits for one more if a refresh started first', async () => {
      const record = await openProject(workspace, 'progress-refresh')
      const { page } = record

      // Give the first refresh a visible change of its own. Logging an entry alone leaves the page data untouched.
      await logProgress(page, 'Started the brief')
      await waitForText(page, '#progress-result', 'Logged “Started the brief”')
      assert.equal(await text(page, '#project-progress'), 'Latest progress: none')

      const refresh = await holdPage(page, 'refresh')
      await button(page, 'Refresh page').click()
      await refresh.rendered

      const logged = actionAnswered(page, 'logProgress')
      await logProgress(page, 'Wrote the brief')
      await logged

      // The first refresh commits the earlier entry while the form waits for a refresh that includes the new one.
      const nextRefresh = await holdPage(page, 'refresh')
      refresh.release()
      await waitForText(page, '#project-progress', 'Latest progress: Started the brief')
      await nextRefresh.rendered
      await button(page, 'Refreshing page…').waitFor()
      await button(page, 'Logging…').waitFor()

      nextRefresh.release()
      await waitForText(page, '#progress-result', 'Logged “Wrote the brief”')
      assert.equal(await text(page, '#project-progress'), 'Latest progress: Wrote the brief')
      assert.equal(record.actions, 2)
      assert.equal(record.refreshes, 2)
      assert.deepEqual(record.errors, [])
    })

    await t.test('a Form submitted before the page hydrates posts natively once, then the page hydrates', async () => {
      const record = await openPage(workspace, { expectedErrors })
      const { page } = record

      // Hold the app's scripts so React can't hydrate. The server's HTML already has the whole form.
      const scripts = deferred<void>()
      await page.route('**/assets/*.js', async (route) => {
        await scripts.promise
        await route.continue()
      })

      await page.goto('/projects/native', { waitUntil: 'commit' })
      await page.getByLabel('New name').fill('Apollo')
      const redirected = page.waitForResponse((response) => response.request().method() === 'POST')
      await page.getByLabel('New name').press('Enter')

      // The server renames the project and sends the browser back to the page, which loads with the new name.
      assert.equal((await redirected).status(), 303)
      scripts.resolve()
      await waitForText(page, '#project-name', 'Apollo')
      await hydrated(page)

      assert.equal(record.submissions, 1)
      assert.equal(record.actions, 0)
      assert.deepEqual(record.documents, [
        `GET ${origin}/projects/native`,
        `POST ${origin}/projects/native`,
        `GET ${origin}/projects/native`,
      ])
      assert.deepEqual(record.errors, [])
    })

    await t.test('hydrating a native invalid answer renders its values without calling onResult', async () => {
      const record = await openPage(workspace, { expectedErrors })
      const { page } = record
      await recordResults(page)
      const scripts = deferred<void>()
      await page.route('**/assets/*.js', async (route) => {
        await scripts.promise
        await route.continue()
      })
      await page.goto('/projects/native-invalid', { waitUntil: 'commit' })
      const name = page.getByLabel('New name')
      await name.fill('   ')
      const answered = page.waitForResponse((response) => response.request().method() === 'POST')
      await name.press('Enter')
      assert.equal((await answered).status(), 422)

      // Check the server's markup before any client code can supply the field result.
      await waitForText(page, '#rename-result', 'Enter a name.')
      assert.equal(await name.getAttribute('aria-invalid'), 'true')
      assert.equal(await name.inputValue(), '   ')

      scripts.resolve()
      await hydrated(page)
      await waitForText(page, '#rename-result', 'Enter a name.')
      assert.equal(await name.inputValue(), '   ')

      // Another Form for the same action also starts with the native answer, but only on its first mount.
      const draft = page.getByLabel('Draft name')
      assert.equal(await draft.inputValue(), '   ')
      await button(page, 'Switch to logging').click()
      assert.equal(await draft.inputValue(), '')
      await button(page, 'Switch to rename').click()
      assert.deepEqual(await draftResult(page), { result: null })
      assert.equal(await name.inputValue(), '   ')
      assert.deepEqual(await results(page), [])
      assert.equal(record.submissions, 1)
      assert.equal(record.actions, 0)
      assert.deepEqual(record.errors, [])
    })

    await t.test('the handler rejects repeated names and onResult receives only preserved fields', async () => {
      const record = await openProject(workspace, 'repeated')
      const { page } = record
      await page.getByLabel('New name').fill('First')
      await page.evaluate(`{
        const form = document.querySelector('input[name="name"]').form
        for (const [name, value] of [['name', 'Second'], ['secret', 'private']]) {
          const field = document.createElement('input')
          Object.assign(field, { type: 'hidden', name, value })
          form.append(field)
        }
      }`)

      const answer = actionAnswered(page, 'rename')
      await button(page, 'Rename').click()
      assert.equal((await answer).status(), 422)
      await waitForText(page, '#rename-result', 'Enter a name.')

      assert.deepEqual(await results(page), [
        {
          status: 'invalid',
          issues: [{ message: 'Enter a name.', path: ['name'] }],
          values: { name: ['First', 'Second'] },
        },
      ])
      assert.equal(await page.getByLabel('New name').inputValue(), '')
      assert.deepEqual(await page.evaluate("window.formResults[0].field('name')"), {
        value: undefined,
        values: ['First', 'Second'],
        error: 'Enter a name.',
      })
      assert.deepEqual(await page.evaluate("window.formResults[0].field('secret')"), {
        value: undefined,
        values: [],
        error: undefined,
      })
      assert.equal(await text(page, '#project-name'), 'Project repeated')
      assert.equal(record.actions, 1)
      assert.equal(record.refreshes, 0)
      assert.deepEqual(record.errors, [])
    })

    await t.test('an argumentless action accepts an empty form with or without JavaScript', async () => {
      // Without JavaScript, the browser posts the hidden field that names the action, and the archive answers.
      const native = await openPage(workspace, { javaScriptEnabled: false, expectedErrors })
      await native.page.goto('/projects/archive-native')
      await button(native.page, 'Archive').click()
      await native.page.getByRole('heading', { name: 'Archived projects' }).waitFor()

      assert.deepEqual(native.documents, [
        `GET ${origin}/projects/archive-native`,
        `POST ${origin}/projects/archive-native`,
        `GET ${origin}/archived`,
      ])

      // After hydration, the call leaves that field out and sends an empty object.
      const record = await openProject(workspace, 'archive-hydrated')
      const archiving = record.page.waitForRequest(
        (request) => request.headers()['x-waypoint-action']?.endsWith(':archive') === true,
      )
      await button(record.page, 'Archive').click()

      assert.equal((await archiving).postData(), '{}')
      await record.page.getByRole('heading', { name: 'Archived projects' }).waitFor()
      assert.equal(record.submissions, 0)
      assert.deepEqual(record.errors, [])
    })

    await t.test(
      'an argumentless handler can ignore extra submit button fields before and after hydration',
      async () => {
        for (const javaScriptEnabled of [false, true]) {
          const record = await openPage(workspace, { javaScriptEnabled, expectedErrors })
          const { page } = record
          const url = `${origin}/projects/archive-extra`
          await page.goto(url)
          if (javaScriptEnabled) await hydrated(page)

          // The archive handler ignores the named submit button and still redirects.
          const archive = button(page, 'Archive')
          await archive.evaluate((element) => {
            Object.assign(element, { name: 'unexpected', value: '' })
          })
          const answered = page.waitForResponse((response) => response.request().method() === 'POST')
          await archive.click()
          const response = await answered
          assert.equal(response.status(), javaScriptEnabled ? 204 : 303)
          await page.getByRole('heading', { name: 'Archived projects' }).waitFor()
          assert.equal(page.url(), origin + '/archived')
          assert.equal(record.refreshes, 0)
          assert.deepEqual(record.errors, [])
        }
      },
    )

    await t.test('a complete document hydrates, calls an action through Waypoint and navigates in place', async () => {
      const detail = workspace.hold('complete', 'detail')
      const record = await openPage(workspace, { expectedErrors })
      const { page } = record

      const visiting = page.goto('/projects/complete/edit')
      await detail.started.promise
      detail.succeed()
      const response = await visiting
      assert.ok(response)

      // The edit route's middleware asked for a complete document, so the detail is already in place.
      const html = await response.text()
      assert.match(html, /<p id="detail">Server detail for complete<\/p>/)
      assert.doesNotMatch(html, /Loading detail/)

      await hydrated(page)
      await rename(page, 'Apollo')
      await waitForText(page, '#rename-result', 'Renamed to Apollo')
      assert.equal(await text(page, '#project-name'), 'Apollo')
      assert.equal(record.refreshes, 1)

      await page.getByRole('link', { name: 'Activity' }).click()
      await page.getByRole('heading', { name: 'Activity' }).waitFor()

      assert.equal(page.url(), `${origin}/projects/complete/activity`)
      assert.deepEqual(record.documents, [`GET ${origin}/projects/complete/edit`])
      assert.equal(record.actions, 1)
      assert.deepEqual(record.errors, [])
    })

    await t.test('a refresh while an action runs keeps the redirect that the action answers with', async () => {
      const record = await openProject(workspace, 'redirect')
      const { page } = record

      const archiving = await holdAction(page, 'archive')
      await button(page, 'Archive').click()
      await archiving.arrived

      const refreshed = page.waitForResponse(
        (response) => response.request().headers()['x-waypoint-revalidate'] === '1',
      )
      await button(page, 'Refresh page').click()
      await refreshed
      await button(page, 'Refresh page').waitFor()

      // A refresh keeps the visit that called the action, so the redirect still applies.
      archiving.release()
      await page.getByRole('heading', { name: 'Archived projects' }).waitFor()

      assert.equal(page.url(), `${origin}/archived`)
      assert.deepEqual(record.documents, [`GET ${origin}/projects/redirect`])
      assert.deepEqual(record.errors, [])
    })
  })
})
