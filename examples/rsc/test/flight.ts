import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'

import { readDocument } from '../../../packages/waypoint/test/helpers/async.ts'
import { withProjectService } from '../../../test/project-service.ts'
import { withBuiltExample } from '../../../test/with-waypoint-server.ts'

const application = new URL('../', import.meta.url)

type RequestHandler = (request: Request) => Promise<Response>

async function loadBuiltHandler() {
  const entry = new URL('../dist/server.mjs', import.meta.url)
  const { default: handle }: { default: RequestHandler } = await import(entry.href)

  return handle
}

/** Query cache keys escape their quotes, and documents escape each Flight row again. Drop the escapes to match JSON. */
function unescaped(text: string) {
  return text.replaceAll('\\', '')
}

test(
  'a failed Server Component loader reaches the enclosing Error inside the streamed layout',
  { timeout: 30_000 },
  async () => {
    await withProjectService(async (service, hold) => {
      const detail = hold('archived', 'detail')
      const update = hold('archived', 'update')

      await withBuiltExample(
        application,
        async (origin) => {
          const response = await fetch(new URL('/projects/archived', origin), { signal: AbortSignal.timeout(15_000) })
          assert.equal(response.status, 200)

          const read = readDocument(response)
          const shell = await read('Loading project details')

          assert.match(shell, /<h1>Projects<\/h1>/)
          assert.doesNotMatch(shell, /<article id="project">/)

          await Promise.all([detail.started.promise, update.started.promise])

          detail.fail()
          const html = await read()

          assert.match(html, /<p id="project-error">Project unavailable<\/p>/)
          assert.doesNotMatch(shell + html, /Project service failed|Internal service failure/)
        },
        { PROJECT_SERVICE_ORIGIN: service },
      )
    })
  },
)

test('disconnecting a pending document aborts its loader reads', { timeout: 30_000 }, async () => {
  await withProjectService(async (service, hold) => {
    const detail = hold('cancel', 'detail')
    const update = hold('cancel', 'update')

    await withBuiltExample(
      application,
      async (origin) => {
        const controller = new AbortController()

        try {
          const response = await fetch(new URL('/projects/cancel', origin), { signal: controller.signal })
          const read = readDocument(response)
          await read('Loading project details')
          await Promise.all([detail.started.promise, update.started.promise])
          controller.abort()

          await assert.rejects(read())
          await Promise.all([detail.closed.promise, update.closed.promise])
        } finally {
          controller.abort()
        }
      },
      { PROJECT_SERVICE_ORIGIN: service },
    )
  })
})

for (const accept of ['text/html', 'text/x-component']) {
  test(`canceling the built ${accept} response closes its upstream loader reads`, { timeout: 10_000 }, async (t) => {
    await withProjectService(async (service, hold) => {
      t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
      const detail = hold('cancel', 'detail')
      const update = hold('cancel', 'update')
      const entry = new URL('../dist/server.mjs', import.meta.url)
      const { default: handle }: { default: (request: Request) => Promise<Response> } = await import(entry.href)

      const request = new Request('https://example.test/projects/cancel', { headers: { accept }, signal: t.signal })
      const response = await handle(request)

      assert.equal(response.status, 200)
      assert.ok(response.body)

      await Promise.all([detail.started.promise, update.started.promise])

      await response.body.cancel('Finished with the document')
      await Promise.all([detail.closed.promise, update.closed.promise])

      assert.equal(request.signal.aborted, false)
    })
  })
}

for (const accept of ['text/html', 'text/x-component']) {
  test(
    `canceling a notes ${accept} response aborts its shared and distinct loaders`,
    { timeout: 15_000 },
    async (t) => {
      await withProjectService(async (service, hold) => {
        t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })

        const alpha = hold('alpha', 'update')
        const beta = hold('beta', 'update')

        const { default: handle }: { default: (request: Request) => Promise<Response> } = await import(
          new URL('../dist/server.mjs', import.meta.url).href
        )

        const request = new Request('https://example.test/notes/alpha', { headers: { accept }, signal: t.signal })
        const response = await handle(request)
        await Promise.all([alpha.started.promise, beta.started.promise])

        assert.equal(response.status, 200)
        assert.ok(response.body)

        await response.body.cancel()
        await Promise.all([alpha.closed.promise, beta.closed.promise])

        assert.equal(alpha.requests, 1)
        assert.equal(beta.requests, 1)
        assert.equal(request.signal.aborted, false)
      })
    },
  )
}

test('overlapping Flight requests each execute the same component input', { timeout: 15_000 }, async (t) => {
  await withProjectService(async (service, hold) => {
    t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })

    const entry = new URL('../dist/server.mjs', import.meta.url)
    const { default: handle }: { default: (request: Request) => Promise<Response> } = await import(entry.href)
    const request = () => new Request('https://example.test/note/shared', { headers: { Accept: 'text/x-component' } })

    const first = hold('shared', 'update')
    const earlier = await handle(request())
    await first.started.promise

    try {
      const second = hold('shared', 'update')
      const later = await handle(request())
      await second.started.promise

      second.succeed()

      assert.match(await later.text(), /Update for shared/)
      assert.equal(second.requests, 1)
      assert.equal(first.requests, 1)
    } finally {
      await earlier.body?.cancel()
      await first.closed.promise
    }
  })
})

test('a failed summary stays selectable data while OpenTasks opts into its Error', { timeout: 15_000 }, async (t) => {
  await withProjectService(async (service, hold) => {
    t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
    hold('alpha', 'update').succeed()
    const summary = hold('alpha', 'summary')

    const handle = await loadBuiltHandler()
    const response = await handle(
      new Request('https://example.test/projects/alpha/summary', { headers: { accept: 'text/html' } }),
    )

    // The summary has its own Pending, so the project streams before the summary is ready.
    const read = readDocument(response)
    const shell = await read('Loading summary')
    assert.match(shell, /<article id="project">/)

    summary.fail()
    const html = shell + (await read())

    assert.match(html, /<p id="summary-failed">Summary unavailable<\/p>/)
    assert.match(html, /<p role="alert" id="open-tasks-error">Open tasks unavailable<button>Retry open tasks<\/button>/)
    assert.doesNotMatch(html, /id="project-error"/)

    assert.match(unescaped(html), /"getProjectSummary\("alpha"\)":\{"status":"rejected"[^}]*"error":\{"status":503\}/)
    assert.doesNotMatch(html, /Internal service failure/)
  })
})

test('a project streams before its activity, which fills in beside it later', { timeout: 15_000 }, async (t) => {
  await withProjectService(async (service, hold) => {
    t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
    hold('alpha', 'update').succeed()
    const activity = hold('alpha', 'activity')

    const handle = await loadBuiltHandler()
    const response = await handle(
      new Request('https://example.test/projects/alpha/activity', { headers: { accept: 'text/html' } }),
    )

    const read = readDocument(response)
    const shell = await read('Loading activity')
    await activity.started.promise

    assert.match(shell, /<article id="project">/)
    assert.match(shell, /<h1>Project details for <!-- -->alpha<\/h1>/)
    assert.doesNotMatch(shell, /id="activity"/)

    activity.succeed()
    const html = await read()

    assert.match(html, /<p id="activity">Recent activity for alpha<\/p>/)
    assert.doesNotMatch(html, /<article id="project">/)
  })
})

test(
  'an activity failure after the project streamed shows the project’s Error in its place',
  { timeout: 15_000 },
  async (t) => {
    await withProjectService(async (service, hold) => {
      t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
      hold('alpha', 'update').succeed()
      const activity = hold('alpha', 'activity')

      const handle = await loadBuiltHandler()
      const response = await handle(
        new Request('https://example.test/projects/alpha/activity', { headers: { accept: 'text/html' } }),
      )

      assert.equal(response.status, 200)
      const read = readDocument(response)
      const shell = await read('Loading activity')

      activity.fail()
      const html = await read()

      // The project has already been sent, so the server shows its Error view where the activity would be.
      assert.match(shell, /<article id="project">/)
      assert.match(html, /<p id="project-error">Project unavailable<\/p>/)
      assert.doesNotMatch(shell + html, /Project service failed|Internal service failure/)
    })
  },
)

test('a navigation sends a summary result before the view that reads it', { timeout: 15_000 }, async (t) => {
  await withProjectService(async (service, hold) => {
    t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
    hold('beta', 'update').succeed()
    const summary = hold('beta', 'summary')

    const handle = await loadBuiltHandler()
    const response = await handle(
      new Request('https://example.test/projects/beta/summary', { headers: { accept: 'text/x-component' } }),
    )

    const read = readDocument(response)
    const destination = await read('"changes":')
    assert.doesNotMatch(destination, /getProjectSummary/)

    summary.succeed()
    const later = await read()
    const body = unescaped(later)

    const result = body.search(/"getProjectSummary\("beta"\)":\{"status":"fulfilled"/)
    const view = body.indexOf('"file":"./routes/summary.tsx"')

    assert.notEqual(result, -1)
    assert.notEqual(view, -1)
    assert.ok(result < view, 'The browser applies the result before it renders the summary view')
    assert.doesNotMatch(destination + later, /"subscriptions"/)
  })
})

test('a failed navigation summary reaches the browser with only its status', { timeout: 15_000 }, async (t) => {
  await withProjectService(async (service, hold) => {
    t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
    hold('beta', 'update').succeed()
    hold('beta', 'summary').fail()

    const handle = await loadBuiltHandler()
    const response = await handle(
      new Request('https://example.test/projects/beta/summary', { headers: { accept: 'text/x-component' } }),
    )
    const body = await response.text()

    assert.match(unescaped(body), /"getProjectSummary\("beta"\)":\{"status":"rejected"[^}]*"error":\{"status":503\}/)
    assert.doesNotMatch(body, /Internal service failure/)
  })
})

function membersRequest(id: string, { user, ...init }: RequestInit & { user?: string }) {
  const headers = new Headers(init.headers)
  if (user) headers.set('Cookie', `demo-user=${user}`)

  return new Request(`https://example.test/projects/${id}/members`, { ...init, headers })
}

const memberRequestKinds = {
  document: { method: 'GET', headers: { accept: 'text/html' } },
  navigation: { method: 'GET', headers: { accept: 'text/x-component' } },
  revalidation: { method: 'GET', headers: { accept: 'text/x-component', 'X-Waypoint-Revalidate': '1' } },
  head: { method: 'HEAD', headers: { accept: 'text/html' } },
}

test(
  'every kind of anonymous members request goes to sign in before any loader runs',
  { timeout: 15_000 },
  async (t) => {
    await withProjectService(async (service, hold) => {
      t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
      const members = hold('alpha', 'members')
      const update = hold('alpha', 'update')

      const handle = await loadBuiltHandler()

      for (const [kind, init] of Object.entries(memberRequestKinds)) {
        const response = await handle(membersRequest('alpha', init))

        assert.equal(response.status, 303, kind)
        assert.equal(
          response.headers.get('Location'),
          'https://example.test/sign-in?next=%2Fprojects%2Falpha%2Fmembers',
          kind,
        )
        assert.equal(response.headers.get('Vary'), 'Accept, X-Waypoint-Component', kind)
        assert.equal(response.body, null, kind)
      }

      // The project layout's loader reads the update, so it never ran either.
      assert.equal(members.requests, 0)
      assert.equal(update.requests, 0)
    })
  },
)

test('a signed-in user outside the project is denied before any loader runs', { timeout: 15_000 }, async (t) => {
  await withProjectService(async (service, hold) => {
    t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
    const members = hold('alpha', 'members')
    const update = hold('alpha', 'update')

    const handle = await loadBuiltHandler()

    for (const [kind, init] of Object.entries(memberRequestKinds)) {
      const response = await handle(membersRequest('alpha', { ...init, user: 'grace' }))

      assert.equal(response.status, 403, kind)
      assert.equal(await response.text(), kind === 'head' ? '' : 'Only project members can see this page.', kind)
    }

    assert.equal(members.requests, 0)
    assert.equal(update.requests, 0)
  })
})

test('signing in returns only to a page on this site', { timeout: 15_000 }, async () => {
  const handle = await loadBuiltHandler()

  // Each `next` address and where signing in sends the visitor afterward.
  const destinations = {
    '/projects/alpha/members': 'https://example.test/projects/alpha/members',
    '': 'https://example.test/sign-in',
    'https://evil.test/': 'https://example.test/sign-in',
    '//evil.test/': 'https://example.test/sign-in',
  }

  for (const [next, destination] of Object.entries(destinations)) {
    const address = `https://example.test/sign-in?${new URLSearchParams({ as: 'ada', next })}`
    const response = await handle(new Request(address, { headers: { accept: 'text/html' } }))

    assert.equal(response.status, 303, next)
    assert.equal(response.headers.get('Location'), destination, next)
  }
})

test(
  'a member’s loaders read with their service token, which never reaches the browser',
  { timeout: 15_000 },
  async (t) => {
    await withProjectService(async (service, hold) => {
      t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
      hold('alpha', 'update').succeed()
      const members = hold('alpha', 'members')
      members.succeed()

      const handle = await loadBuiltHandler()

      const document = await handle(membersRequest('alpha', { headers: { accept: 'text/html' }, user: 'ada' }))
      const html = await document.text()
      const navigation = await handle(membersRequest('alpha', { headers: { accept: 'text/x-component' }, user: 'ada' }))
      const flight = await navigation.text()

      assert.equal(document.status, 200)
      assert.equal(navigation.status, 200)

      // No cache may keep a signed-in document after sign-out. Navigation responses are never stored either.
      assert.equal(document.headers.get('Cache-Control'), 'no-store')
      assert.equal(navigation.headers.get('Cache-Control'), 'no-store')

      assert.match(html, /Ada Lovelace/)
      assert.match(html, /<li>Lead for alpha<\/li>/)
      assert.match(flight, /Lead for alpha/)
      assert.doesNotMatch(html + flight, /demo-token/)

      const reads = await Promise.all([members.next(), members.next()])
      assert.deepEqual(
        reads.map(({ authorization }) => authorization),
        ['Bearer demo-token-ada', 'Bearer demo-token-ada'],
      )
    })
  },
)

test('concurrent members requests each send their own user’s service token', { timeout: 15_000 }, async (t) => {
  await withProjectService(async (service, hold) => {
    t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
    hold('alpha', 'update').succeed()
    hold('gamma', 'update').succeed()
    const alpha = hold('alpha', 'members')
    const gamma = hold('gamma', 'members')

    const handle = await loadBuiltHandler()
    const responses = Promise.all([
      handle(membersRequest('alpha', { headers: { accept: 'text/html' }, user: 'ada' })),
      handle(membersRequest('gamma', { headers: { accept: 'text/html' }, user: 'grace' })),
    ])

    // Both requests wait for the project service at the same time.
    const [adaRead, graceRead] = await Promise.all([alpha.next(), gamma.next()])
    alpha.succeed()
    gamma.succeed()

    const [adaResponse, graceResponse] = await responses
    const [adaPage, gracePage] = await Promise.all([adaResponse.text(), graceResponse.text()])

    assert.equal(adaRead.authorization, 'Bearer demo-token-ada')
    assert.equal(graceRead.authorization, 'Bearer demo-token-grace')
    assert.match(adaPage, /Ada Lovelace/)
    assert.doesNotMatch(adaPage, /Grace Hopper/)
    assert.match(gracePage, /Grace Hopper/)
    assert.doesNotMatch(gracePage, /Ada Lovelace/)
  })
})

test('disconnecting a member’s pending document closes its members read', { timeout: 15_000 }, async (t) => {
  await withProjectService(async (service, hold) => {
    t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
    hold('alpha', 'update').succeed()
    const members = hold('alpha', 'members')

    const handle = await loadBuiltHandler()
    const controller = new AbortController()

    try {
      const response = await handle(
        membersRequest('alpha', { headers: { accept: 'text/html' }, user: 'ada', signal: controller.signal }),
      )
      const read = readDocument(response)
      await read('Loading project details')
      await members.started.promise

      controller.abort()

      await assert.rejects(read())
      await members.closed.promise
      assert.equal(members.requests, 1)
    } finally {
      controller.abort()
    }
  })
})

test('the members page names the project its address names', { timeout: 15_000 }, async (t) => {
  await withProjectService(async (service, hold) => {
    t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
    const handle = await loadBuiltHandler()
    const members = { alpha: 'ada', beta: 'ada', gamma: 'grace' }

    for (const [id, user] of Object.entries(members)) {
      hold(id, 'update').succeed()
      hold(id, 'members').succeed()

      const document = await handle(membersRequest(id, { headers: { accept: 'text/html' }, user }))
      const html = await document.text()
      const navigation = await handle(membersRequest(id, { headers: { accept: 'text/x-component' }, user }))
      const flight = await navigation.text()

      assert.match(html, new RegExp(`<h2>Members of <!-- -->${id}</h2>`), id)
      assert.match(html, new RegExp(`<li>Lead for ${id}</li>`), id)

      // The heading and the members query read the project's params, so the members loader sends no project ID.
      assert.match(flight, new RegExp(`Lead for ${id}`), id)
      assert.doesNotMatch(flight, /projectId/, id)
    }
  })
})

test('a members document compares with the project that ?compare= names', { timeout: 15_000 }, async (t) => {
  await withProjectService(async (service, hold) => {
    t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
    hold('alpha', 'update').succeed()
    hold('alpha', 'members').succeed()
    hold('beta', 'members').succeed()

    const handle = await loadBuiltHandler()
    const request = (search: string) =>
      new Request(`https://example.test/projects/alpha/members${search}`, {
        headers: { accept: 'text/html', Cookie: 'demo-user=ada' },
      })

    const comparing = await (await handle(request('?compare=beta'))).text()
    assert.match(comparing, /<button aria-pressed="true">beta<\/button>/)
    assert.match(comparing, /<ul aria-label="Members of beta"><li>Lead for beta<\/li>/)

    const alone = await (await handle(request(''))).text()
    assert.match(alone, /<button aria-pressed="true">No project<\/button>/)
    assert.doesNotMatch(alone, /Members of beta/)
  })
})

test(
  'a project’s server-only detail links to the edit page of the project its address names',
  { timeout: 15_000 },
  async (t) => {
    await withProjectService(async (service, hold) => {
      t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
      const handle = await loadBuiltHandler()

      for (const id of ['alpha', 'beta']) {
        hold(id, 'update').succeed()
        hold(id, 'detail').succeed()

        const address = `https://example.test/projects/${id}`
        const html = await (await handle(new Request(address, { headers: { accept: 'text/html' } }))).text()
        const flight = await (await handle(new Request(address, { headers: { accept: 'text/x-component' } }))).text()

        assert.match(html, new RegExp(`<p id="server-content">Server detail for ${id}</p>`), id)
        assert.match(html, new RegExp(`<a href="/projects/${id}/edit">Edit detail</a>`), id)

        // The detail's select reads the ID from the project's params.
        assert.ok(flight.includes(`{"to":"/projects/:id/edit","params":{"id":"${id}"},"children":"Edit detail"}`), id)
      }
    })
  },
)

test(
  'the activity document shows the project’s name, then the update from the project’s own read',
  { timeout: 15_000 },
  async (t) => {
    await withProjectService(async (service, hold) => {
      t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
      const update = hold('alpha', 'update')
      hold('alpha', 'activity').succeed()

      const handle = await loadBuiltHandler()
      const response = await handle(
        new Request('https://example.test/projects/alpha/activity', { headers: { accept: 'text/html' } }),
      )

      // The activity streams while the project's update is still being read.
      const read = readDocument(response)
      const shell = await read('Loading the latest update')
      await update.started.promise

      assert.match(shell, /<h2>Activity for <!-- -->Project alpha<\/h2>/)
      assert.match(shell, /<p id="activity-title">Project alpha<\/p>/)
      assert.doesNotMatch(shell, /id="activity-update"/)

      update.succeed()
      const html = await read()

      assert.match(html, /<p id="activity-update">Latest: <!-- -->Update for alpha<\/p>/)
      assert.match(html, /<p id="deferred">Update for alpha<\/p>/)
      assert.equal(update.requests, 1)
    })
  },
)

/** Read the name the server gives the project route's actions from a page's Flight data, as the browser does. */
async function projectActions(handle: RequestHandler) {
  const page = await handle(
    new Request('https://example.test/projects/alpha', { headers: { accept: 'text/x-component' } }),
  )
  const owner = /"owner":"([0-9a-f]{32})"/.exec(await page.text())?.[1]
  assert.ok(owner)

  return { owner, rename: `${owner}:rename` }
}

/** Call an action the way the browser does: a same-origin JSON POST to the page that names the action. */
function actionRequest(path: string, identity: string, input: unknown, { user, headers }: ActionRequestOptions = {}) {
  return new Request(new URL(path, 'https://example.test'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://example.test',
      'Sec-Fetch-Site': 'same-origin',
      'X-Waypoint-Action': identity,
      ...(user && { Cookie: `demo-user=${user}` }),
      ...headers,
    },
    body: JSON.stringify(input),
  })
}

type ActionRequestOptions = { user?: string; headers?: Record<string, string> }

async function projectName(handle: RequestHandler, id: string) {
  const response = await handle(
    new Request(`https://example.test/projects/${id}`, { headers: { accept: 'text/html' } }),
  )
  return /<p id="project-name">([^<]*)<\/p>/.exec(await response.text())?.[1]
}

test('a member renames a project, and the next document loads the new name', { timeout: 15_000 }, async () => {
  const handle = await loadBuiltHandler()
  const { rename } = await projectActions(handle)

  const response = await handle(actionRequest('/projects/beta/summary', rename, { name: '  Beacon ' }, { user: 'ada' }))

  assert.equal(response.status, 200)
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.deepEqual(await response.json(), { data: { name: 'Beacon' } })
  assert.equal(await projectName(handle, 'beta'), 'Beacon')
})

test('only project members can rename a project', { timeout: 15_000 }, async () => {
  const handle = await loadBuiltHandler()
  const { rename } = await projectActions(handle)

  const anonymous = await handle(actionRequest('/projects/gamma', rename, { name: 'Anonymous' }))
  const outsider = await handle(actionRequest('/projects/gamma', rename, { name: 'Outsider' }, { user: 'ada' }))

  // The browser can't read a redirect it doesn't follow, so the sign-in address arrives in a header.
  assert.equal(anonymous.status, 204)
  assert.equal(anonymous.headers.get('X-Waypoint-Redirect'), 'https://example.test/sign-in?next=%2Fprojects%2Fgamma')
  assert.equal(outsider.status, 403)
  assert.equal(await projectName(handle, 'gamma'), 'Project gamma')
})

test('a rename with an invalid name returns the issues and changes nothing', { timeout: 15_000 }, async () => {
  const handle = await loadBuiltHandler()
  const { rename } = await projectActions(handle)

  const response = await handle(actionRequest('/projects/alpha', rename, { name: '   ' }, { user: 'ada' }))

  assert.equal(response.status, 422)
  assert.deepEqual(await response.json(), { issues: [{ message: 'Enter a project name.', path: ['name'] }] })
  assert.equal(await projectName(handle, 'alpha'), 'Project alpha')
})

test('requests that aren’t a valid action call never rename a project', { timeout: 15_000 }, async () => {
  const handle = await loadBuiltHandler()
  const { owner, rename } = await projectActions(handle)
  const input = { name: 'Changed' }

  const rejected = {
    'a cross-site request': [403, rename, { 'Sec-Fetch-Site': 'cross-site' }],
    // A Form converts its fields to JSON before it calls the action, so the JSON protocol never reads form fields.
    'URL-encoded fields': [415, rename, { 'Content-Type': 'application/x-www-form-urlencoded' }],
    'an undeclared action': [404, `${owner}:delete`, {}],
    'an owner the server never named': [404, `${'0'.repeat(32)}:rename`, {}],
  } as const

  for (const [kind, [status, identity, headers]] of Object.entries(rejected)) {
    const response = await handle(actionRequest('/projects/alpha', identity, input, { headers, user: 'ada' }))

    assert.equal(response.status, status, kind)
  }

  // The project route doesn't match this page, so the page can't run its action.
  assert.equal((await handle(actionRequest('/note/alpha', rename, input, { user: 'ada' }))).status, 404)

  const get = await handle(
    new Request('https://example.test/projects/alpha', {
      headers: { accept: 'text/html', Cookie: 'demo-user=ada', 'X-Waypoint-Action': rename },
    }),
  )

  assert.equal(get.status, 200)
  assert.equal(await projectName(handle, 'alpha'), 'Project alpha')
})

test('logged progress answers without asking the browser to refresh the page', { timeout: 15_000 }, async () => {
  const handle = await loadBuiltHandler()
  const page = await handle(
    new Request('https://example.test/projects/gamma/edit', { headers: { accept: 'text/x-component' } }),
  )
  const owner = /"owner":"([0-9a-f]{32})","names":\["editDetail","logProgress"\]/.exec(await page.text())?.[1]
  assert.ok(owner)

  const logged = await handle(
    actionRequest('/projects/gamma/edit', `${owner}:logProgress`, { entry: ' Wrote the brief ' }, { user: 'grace' }),
  )
  assert.equal(logged.status, 200)
  assert.equal(logged.headers.get('X-Waypoint-Action-Revalidate'), 'none')
  assert.deepEqual(await logged.json(), { data: { entry: 'Wrote the brief' } })

  // A saved detail keeps the default, since the edit page shows it, so the browser refreshes the page after it.
  const saved = await handle(
    actionRequest(
      '/projects/gamma/edit',
      `${owner}:editDetail`,
      { detail: 'Server detail for gamma' },
      { user: 'grace' },
    ),
  )
  assert.equal(saved.status, 200)
  assert.equal(saved.headers.has('X-Waypoint-Action-Revalidate'), false)

  // A denial from the project's middleware is an ordinary answer, and logs nothing.
  const denied = await handle(
    actionRequest('/projects/gamma/edit', `${owner}:logProgress`, { entry: 'Outsider' }, { user: 'ada' }),
  )
  assert.equal(denied.status, 403)
  assert.equal(denied.headers.has('X-Waypoint-Action-Revalidate'), false)

  const activity = await handle(
    new Request('https://example.test/projects/gamma/activity', { headers: { accept: 'text/x-component' } }),
  )
  const payload = await activity.text()
  assert.match(payload, /Wrote the brief/)
  assert.doesNotMatch(payload, /Outsider/)
})

/** Submit a form the way a browser without JavaScript does: a URL-encoded POST from this site's page. */
function formSubmission(path: string, fields: [string, string][], { user, headers }: ActionRequestOptions = {}) {
  return new Request(new URL(path, 'https://example.test'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'text/html',
      Origin: 'https://example.test',
      'Sec-Fetch-Site': 'same-origin',
      ...(user && { Cookie: `demo-user=${user}` }),
      ...headers,
    },
    body: new URLSearchParams(fields),
  })
}

/** Read the empty hidden field that names an action in a Form, as the page's HTML renders it. */
async function formField(handle: RequestHandler, action: string) {
  const page = await handle(new Request('https://example.test/projects/alpha', { headers: { accept: 'text/html' } }))
  const html = await page.text()
  const name = new RegExp(`<input type="hidden" name="(\\$waypoint-action:[0-9a-f]{32}:${action})"/>`).exec(html)?.[1]
  assert.ok(name, `The page names the ${action} action in a hidden field.`)

  return [name, ''] as [string, string]
}

test(
  'a form submitted without JavaScript renames the project and redirects back to the page',
  { timeout: 15_000 },
  async () => {
    const handle = await loadBuiltHandler()
    const rename = await formField(handle, 'rename')

    const response = await handle(
      formSubmission('/projects/beta?tab=settings', [rename, ['name', ' Beta Prime ']], { user: 'ada' }),
    )

    assert.equal(response.status, 303)
    assert.equal(response.headers.get('Location'), '/projects/beta?tab=settings')
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.equal(await projectName(handle, 'beta'), 'Beta Prime')
  },
)

test('a form with an invalid name answers with the page, its message and the name', { timeout: 15_000 }, async () => {
  const handle = await loadBuiltHandler()
  const rename = await formField(handle, 'rename')

  const fields: [string, string][] = [rename, ['name', '   '], ['password', 'hunter2-secret']]
  const response = await handle(formSubmission('/projects/alpha', fields, { user: 'ada' }))
  const html = await response.text()

  assert.equal(response.status, 422)
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.match(html, /<output id="rename-result">Enter a project name\.<\/output>/)
  assert.match(html, /<input name="name" value="   "\/>/)
  assert.equal(await projectName(handle, 'alpha'), 'Project alpha')

  // The rename action preserves only the name. No other field reaches the HTML or the Flight data in its scripts.
  assert.doesNotMatch(html, /hunter2-secret/)
})

test(
  'the page for an invalid form submission waits for its loaders, so it shows them without JavaScript',
  { timeout: 30_000 },
  async () => {
    await withProjectService(async (service, hold) => {
      const detail = hold('alpha', 'detail')
      const update = hold('alpha', 'update')

      await withBuiltExample(
        application,
        async (origin) => {
          const url = new URL('/projects/alpha', origin)
          const page = fetch(url, { signal: AbortSignal.timeout(15_000) }).then((response) => response.text())
          ;(await detail.next()).respond(200, 'Server detail for alpha')
          ;(await update.next()).respond(200, 'Update for alpha')
          const field = /name="(\$waypoint-action:[0-9a-f]{32}:rename)"/.exec(await page)![1]!

          // Node's fetch sends no fetch metadata, so the server compares this origin with its own.
          const submitted = fetch(url, {
            method: 'POST',
            headers: { Origin: origin, Cookie: 'demo-user=ada' },
            body: new URLSearchParams([
              [field, ''],
              ['name', '   '],
            ]),
            redirect: 'manual',
            signal: AbortSignal.timeout(15_000),
          })

          const [detailRead, updateRead] = await Promise.all([detail.next(), update.next()])
          const waiting = await Promise.race([submitted.then(() => 'answered'), delay(250, 'waiting')])
          assert.equal(waiting, 'waiting', 'The page waits for every loader before it answers.')

          detailRead.respond(200, 'Server detail for alpha')
          updateRead.respond(200, 'Update for alpha')

          const response = await submitted
          const html = await response.text()

          assert.equal(response.status, 422)
          assert.match(html, /<output id="rename-result">Enter a project name\.<\/output>/)
          assert.match(html, /<input name="name" value="   "\/>/)
          assert.match(html, /<p id="deferred">Update for alpha<\/p>/)
          assert.match(html, /<p id="server-content">Server detail for alpha<\/p>/)

          // Every part of the page is in place. Nothing waits for a script to reveal it.
          assert.doesNotMatch(html, /<div hidden id="S:\d+">|<!--\$\?-->|\$RC\(|project-pending|update-pending/)
        },
        { PROJECT_SERVICE_ORIGIN: service },
      )
    })
  },
)

test(
  'the edit page asks for a complete document, and a navigation to it still streams',
  { timeout: 30_000 },
  async () => {
    await withProjectService(async (service, hold) => {
      const detail = hold('alpha', 'detail')
      const update = hold('alpha', 'update')

      await withBuiltExample(
        application,
        async (origin) => {
          const url = new URL('/projects/alpha/edit', origin)
          const page = fetch(url, { signal: AbortSignal.timeout(15_000) })

          const [detailRead, updateRead] = await Promise.all([detail.next(), update.next()])
          const waiting = await Promise.race([page.then(() => 'answered'), delay(250, 'waiting')])
          assert.equal(waiting, 'waiting', 'The page waits for every loader before it answers.')

          detailRead.respond(200, 'Server detail for alpha')
          updateRead.respond(200, 'Update for alpha')

          const html = await (await page).text()
          assert.match(html, /<textarea name="detail">Server detail for alpha<\/textarea>/)
          assert.match(html, /<p id="deferred">Update for alpha<\/p>/)
          assert.doesNotMatch(html, /<div hidden id="S:\d+">|<!--\$\?-->|\$RC\(|project-pending|update-pending/)

          // Client navigation reads Flight, which streams whatever the page's documents ask for.
          const navigation = await fetch(url, {
            headers: { Accept: 'text/x-component' },
            signal: AbortSignal.timeout(15_000),
          })
          const read = readDocument(navigation)
          const [nextDetail, nextUpdate] = await Promise.all([detail.next(), update.next()])
          assert.doesNotMatch(await read('"pattern":"/projects/:id/edit"'), /Server detail for alpha|Update for alpha/)

          nextDetail.respond(200, 'Server detail for alpha')
          nextUpdate.respond(200, 'Update for alpha')
          const rest = await read()
          assert.match(rest, /Server detail for alpha/)
          assert.match(rest, /Update for alpha/)
        },
        { PROJECT_SERVICE_ORIGIN: service },
      )
    })
  },
)

test('a form’s submit button chooses the input of the action that form names', { timeout: 15_000 }, async () => {
  const handle = await loadBuiltHandler()
  const setStatus = await formField(handle, 'setStatus')

  const paused = await handle(formSubmission('/projects/beta', [setStatus, ['status', 'paused']], { user: 'ada' }))
  const unknown = await handle(formSubmission('/projects/beta', [setStatus, ['status', 'archived']], { user: 'ada' }))

  assert.equal(paused.status, 303)
  assert.equal(unknown.status, 422)
  assert.match(await unknown.text(), /<output id="status-result">Choose a status\.<\/output>/)
})

test('a form submission is authorized like a call from the browser', { timeout: 15_000 }, async () => {
  const handle = await loadBuiltHandler()
  const rename = await formField(handle, 'rename')

  const anonymous = await handle(formSubmission('/projects/gamma', [rename, ['name', 'Anonymous']]))
  const outsider = await handle(formSubmission('/projects/gamma', [rename, ['name', 'Outsider']], { user: 'ada' }))

  // The browser follows an ordinary redirect to sign in.
  assert.equal(anonymous.status, 303)
  assert.equal(anonymous.headers.get('Location'), 'https://example.test/sign-in?next=%2Fprojects%2Fgamma')
  assert.equal(outsider.status, 403)
  assert.equal(await projectName(handle, 'gamma'), 'Project gamma')
})

test('form submissions that aren’t a valid action call never rename a project', { timeout: 15_000 }, async () => {
  const handle = await loadBuiltHandler()
  const [field] = await formField(handle, 'rename')
  const owner = /[0-9a-f]{32}/.exec(field)![0]
  const name: [string, string] = ['name', 'Changed']

  const rejected: Record<string, [number, [string, string][], Record<string, string>]> = {
    'a cross-site submission': [403, [[field, ''], name], { 'Sec-Fetch-Site': 'cross-site' }],
    'a submission from another origin': [
      403,
      [[field, ''], name],
      { 'Sec-Fetch-Site': '', Origin: 'https://evil.test' },
    ],
    'a submission from the same host over HTTP': [
      403,
      [[field, ''], name],
      { 'Sec-Fetch-Site': '', Origin: 'http://example.test' },
    ],
    'a submission that doesn’t say where it came from': [
      403,
      [[field, ''], name],
      { 'Sec-Fetch-Site': '', Origin: '' },
    ],
    'a multipart submission': [415, [[field, ''], name], { 'Content-Type': 'multipart/form-data; boundary=x' }],
    'a submission that names no action': [400, [name], {}],
    'an undeclared action': [404, [[`$waypoint-action:${owner}:delete`, ''], name], {}],
    'an owner the server never named': [404, [[`$waypoint-action:${'0'.repeat(32)}:rename`, ''], name], {}],
  }

  for (const [kind, [status, fields, headers]] of Object.entries(rejected)) {
    const request = formSubmission('/projects/alpha', fields, { user: 'ada', headers })
    for (const [header, value] of Object.entries(headers)) if (value === '') request.headers.delete(header)

    assert.equal((await handle(request)).status, status, kind)
  }

  // The project route doesn't match this page, so the page can't run its action.
  assert.equal((await handle(formSubmission('/note/alpha', [[field, ''], name], { user: 'ada' }))).status, 404)
  assert.equal(await projectName(handle, 'alpha'), 'Project alpha')
})

test('the project actions and their schemas stay out of the browser build', async () => {
  const assets = new URL('../dist/client/assets/', import.meta.url)

  for (const file of await readdir(assets)) {
    const code = await readFile(new URL(file, assets), 'utf8')

    assert.doesNotMatch(
      code,
      /Enter a project name|Choose a status|renameProject|setProjectStatus|Only project members can change/,
      file,
    )
  }
})

const membersComponent = 'components/ProjectMembers.tsx'

/** Ask for a managed component the way the browser does: a same-origin GET to the page it appears on. */
function componentRequest(
  path: string,
  props: string,
  { user, file = membersComponent, headers, method = 'GET' }: ComponentRequestOptions = {},
) {
  return new Request(new URL(path, 'https://example.test'), {
    method,
    headers: {
      Accept: 'text/x-component',
      'Sec-Fetch-Site': 'same-origin',
      'X-Waypoint-Component': encodeURIComponent(file),
      'X-Waypoint-Component-Props': encodeURIComponent(props),
      ...(user && { Cookie: `demo-user=${user}` }),
      ...headers,
    },
  })
}

type ComponentRequestOptions = { user?: string; file?: string; headers?: Record<string, string>; method?: string }

test('a member loads the members of another of their projects', { timeout: 15_000 }, async (t) => {
  await withProjectService(async (service, hold) => {
    t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
    const alpha = hold('alpha', 'members')
    const beta = hold('beta', 'members')
    beta.succeed()

    const handle = await loadBuiltHandler()
    const response = await handle(componentRequest('/projects/alpha/members', '{"projectId":"beta"}', { user: 'ada' }))

    assert.equal(response.status, 200)
    assert.equal(response.headers.get('Content-Type'), 'text/x-component')
    assert.equal(response.headers.get('Cache-Control'), 'no-store')
    assert.equal(response.headers.get('Vary'), 'Accept, X-Waypoint-Component')

    // The component's own store sends its query result, and the page's route loader never ran.
    const body = await response.text()
    assert.match(unescaped(body), /"getProjectMembers\("beta"\)":\{"status":"fulfilled"/)
    assert.match(body, /Lead for beta/)
    assert.equal(alpha.requests, 0)
    assert.equal((await beta.next()).authorization, 'Bearer demo-token-ada')
  })
})

test('a component loader authorizes the props it receives, whatever page they arrive on', async (t) => {
  await withProjectService(async (service, hold) => {
    t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
    const gamma = hold('gamma', 'members')

    const handle = await loadBuiltHandler()
    const pages = ['/projects/alpha/members', '/projects/gamma']

    for (const page of pages) {
      const response = await handle(componentRequest(page, '{"projectId":"gamma"}', { user: 'ada' }))
      const body = await response.text()

      // The component answers with its Error, and nothing about gamma's members.
      assert.equal(response.status, 200, page)
      assert.match(body, /"failed":true/, page)
      assert.doesNotMatch(body, /Lead for gamma|Only members of gamma/, page)
    }

    assert.equal(gamma.requests, 0)
  })
})

test('a component request passes the page’s middleware first', { timeout: 15_000 }, async (t) => {
  await withProjectService(async (service, hold) => {
    t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
    const beta = hold('beta', 'members')

    const handle = await loadBuiltHandler()
    const anonymous = await handle(componentRequest('/projects/alpha/members', '{"projectId":"beta"}'))
    const outsider = await handle(
      componentRequest('/projects/alpha/members', '{"projectId":"gamma"}', { user: 'grace' }),
    )

    // The browser can't read a redirect it doesn't follow, so the sign-in address arrives in a header.
    assert.equal(anonymous.status, 204)
    assert.equal(
      anonymous.headers.get('X-Waypoint-Redirect'),
      'https://example.test/sign-in?next=%2Fprojects%2Falpha%2Fmembers',
    )
    assert.equal(outsider.status, 403)
    assert.equal(await outsider.text(), 'Only project members can see this page.')
    assert.equal(beta.requests, 0)
  })
})

test('requests that aren’t a valid component call never run a loader', { timeout: 15_000 }, async (t) => {
  await withProjectService(async (service, hold) => {
    t.mock.property(process, 'env', { ...process.env, PROJECT_SERVICE_ORIGIN: service })
    const beta = hold('beta', 'members')
    const update = hold('beta', 'update')

    const handle = await loadBuiltHandler()
    const valid = '{"projectId":"beta"}'

    const rejected: Record<string, [number, Request]> = {
      'a POST': [405, componentRequest('/projects/alpha/members', valid, { user: 'ada', method: 'POST' })],
      'a cross-site request': [
        403,
        componentRequest('/projects/alpha/members', valid, {
          user: 'ada',
          headers: { 'Sec-Fetch-Site': 'cross-site' },
        }),
      ],
      'props too large to read': [
        431,
        componentRequest('/projects/alpha/members', JSON.stringify({ projectId: 'b'.repeat(5000) }), { user: 'ada' }),
      ],
      // ProjectNote has no props schema, so the browser can't load it.
      'a component that doesn’t opt in': [
        404,
        componentRequest('/projects/alpha/members', valid, { user: 'ada', file: 'components/ProjectNote.tsx' }),
      ],
      'a path the server never built': [
        404,
        componentRequest('/projects/alpha/members', valid, { user: 'ada', file: 'routes/members.tsx' }),
      ],
      'malformed props': [400, componentRequest('/projects/alpha/members', '{"projectId":', { user: 'ada' })],
      'props that aren’t an object': [400, componentRequest('/projects/alpha/members', '["beta"]', { user: 'ada' })],
    }

    for (const [kind, [status, request]] of Object.entries(rejected)) {
      const response = await handle(request)
      assert.equal(response.status, status, kind)
    }

    // Props the schema rejects reach the component's Error, which offers no retry.
    const invalid = await handle(componentRequest('/projects/alpha/members', '{"projectId":1}', { user: 'ada' }))
    const body = await invalid.text()
    assert.equal(invalid.status, 200)
    assert.match(body, /"retryable":false,"failed":true/)

    assert.equal(beta.requests, 0)
    assert.equal(update.requests, 0)
  })
})

test('the members component’s loader and authorization stay out of the browser build', async () => {
  const assets = new URL('../dist/client/assets/', import.meta.url)

  for (const file of await readdir(assets)) {
    const code = await readFile(new URL(file, assets), 'utf8')

    assert.doesNotMatch(code, /can see its members|strictObject/, file)
  }
})
