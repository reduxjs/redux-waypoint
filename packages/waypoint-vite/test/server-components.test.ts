import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createBuilder, createServer, isRunnableDevEnvironment } from 'vite'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'

import { defineRoutes, index, layout, route } from '../../waypoint/src/index'
import { readDocument } from '../../waypoint/test/helpers/async'
import { waypoint } from '../src'
import { copyDevelopmentFixture } from './development-fixture'
import { sourceAliases } from './source-aliases'
import { createUpstream } from './upstream'

type Handler = (request: Request) => Promise<Response>

const root = fileURLToPath(new URL('./fixtures/server-components/', import.meta.url))
const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))

const upstream = createUpstream({
  '/projects/atlas/activity': 'Atlas shipped the search redesign',
  '/projects/atlas/detail': 'Atlas has four open tasks',
  '/projects/atlas/status': 'Atlas is on track',
})
const hold = upstream.hold

const routes = defineRoutes([
  layout('./routes/shell.tsx', [
    index('./routes/projects.server.tsx'),
    route('schedule', './routes/schedule.server.jsx'),
    route('projects/:id', './routes/project.server.tsx'),
    route('panels/:id', './routes/panels.server.tsx'),
    route('summary/:id', './routes/summary.server.tsx'),
    route('status/:id', './routes/status.server.tsx'),
    route('notes', './routes/notes.tsx', [index('./routes/pinned.server.tsx')]),
  ]),
])

/** These routes expose a client import of server code, including a client leaf rendered by an explicit server route. */
const leaks = [
  {
    reaches: 'a Server Component',
    route: './routes/leaky-component.server.tsx',
    clientFile: '/labels.tsx',
    module: /components\/Initials\.server\.tsx/,
  },
  {
    reaches: 'a server helper',
    route: './routes/leaky-helper.tsx',
    clientFile: '/routes/leaky-helper.tsx',
    module: /projects\.server\.ts/,
  },
]

let origin: string
let directory: string
let handle: Handler

beforeAll(async () => {
  origin = await upstream.listen()
  process.env.PROJECT_SERVICE_ORIGIN = origin

  await mkdir(artifacts, { recursive: true })
  directory = await mkdtemp(join(artifacts, 'server-components-'))

  const builder = await createBuilder({
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [waypoint({ routes })],
    build: { outDir: directory },
  })

  await builder.buildApp()

  handle = (await import(pathToFileURL(join(directory, 'server.mjs')).href)).default
}, 60_000)

afterEach(() => upstream.reset())

afterAll(async () => {
  delete process.env.PROJECT_SERVICE_ORIGIN
  await upstream.close()
  await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

/** The markup of a document, without its scripts and comments. */
function markup(html: string) {
  return html.replace(/<script\b[^>]*>[\s\S]*?<\/script>|<!--[\s\S]*?-->/gi, '')
}

function request(path: string, headers: Record<string, string> = {}) {
  return handle(new Request(new URL(path, origin), { headers }))
}

async function builtCode(environment: 'rsc' | 'ssr' | 'client') {
  const output = join(directory, environment)
  const scripts = (await readdir(output, { recursive: true })).filter((file) => file.endsWith('.js'))

  return (await Promise.all(scripts.map((file) => readFile(join(output, file), 'utf8')))).join('\n')
}

describe('a reusable Server Component', () => {
  test('renders in a server route with the Server Components it renders, and only the RSC build has its code', async () => {
    const html = markup(await readDocument(await request('/projects/atlas'))())

    expect(html).toContain(
      '<h1 id="project-heading" data-rendered="server-component-only"><abbr title="atlas">AT</abbr> Project atlas</h1>',
    )

    const rsc = await builtCode('rsc')
    expect(rsc).toContain('server-component-only')
    expect(rsc).toContain('server-helper-only')

    for (const environment of ['ssr', 'client'] as const) {
      const code = await builtCode(environment)

      expect(code).not.toContain('server-component-only')
      expect(code).not.toContain('server-helper-only')
    }
  })

  test('renders ordinary JSX and TSX client leaves with Flight props and server children', async () => {
    const response = await request('/schedule')
    expect(response.status).toBe(200)
    const html = markup(await response.text())
    expect(html).toContain('Schedule for 2027-02-01')
    expect(html).toContain('Agenda for 2027-02-01')
    expect(html).toContain('Confirm Atlas for Ada')
    expect(html).toContain('id="project-heading"')

    const rsc = await builtCode('rsc')
    expect(rsc).not.toContain('Agenda for ')
    expect(rsc).not.toContain('assignment-toggle')
    for (const environment of ['ssr', 'client'] as const) {
      const code = await builtCode(environment)
      expect(code).toContain('Agenda for ')
      expect(code).toContain('assignment-toggle')
    }
  })

  test('streams into the Suspense boundary a Server Component renders around it', async () => {
    const activity = hold('/projects/atlas/activity')
    const read = readDocument(await request('/projects/atlas'))

    let html = markup(await read('id="activity-pending"'))
    expect(html).toContain('rel="modulepreload"')
    expect(html).toContain('id="project-heading"')
    expect(html).not.toContain('Atlas shipped the search redesign')

    activity.succeed()
    html = markup(await read())

    expect(html).toContain('<p id="activity">Atlas shipped the search redesign</p>')
  })

  test('suspends to its route’s Pending view when nothing inside the route catches it', async () => {
    const activity = hold('/projects/atlas/activity')
    const read = readDocument(await request('/summary/atlas'))

    let html = markup(await read('id="summary-pending"'))
    expect(html).not.toContain('Atlas shipped the search redesign')

    activity.succeed()
    html = markup(await read())

    expect(html).toContain('<section id="summary">')
    expect(html).toContain('<p id="activity">Atlas shipped the search redesign</p>')
  })

  test('reaches a client component as its children', async () => {
    const response = await request('/')
    const html = markup(await response.text())

    expect(html).toContain('<a href="/projects/atlas"><abbr title="atlas">AT</abbr> Open atlas</a>')

    const flight = await (await request('/', { Accept: 'text/x-component' })).text()

    // The link's children arrive as the elements the Server Component rendered.
    expect(flight).toContain('["$","abbr",null,{"title":"atlas","children":"AT"}]," Open ","atlas"')
  })

  test('renders for a navigation, and again for each refresh', async () => {
    const navigation = await (await request('/projects/atlas', { Accept: 'text/x-component' })).text()

    expect(navigation).toContain('"id":"project-heading","data-rendered":"server-component-only"')
    expect(navigation).toContain('Atlas shipped the search redesign')
    expect(upstream.requests('/projects/atlas/activity')).toBe(1)

    const refresh = await request('/projects/atlas', { Accept: 'text/x-component', 'X-Waypoint-Revalidate': '1' })

    expect(await refresh.text()).toContain('Atlas shipped the search redesign')
    expect(upstream.requests('/projects/atlas/activity')).toBe(2)
  })
})

describe('a managed component rendered by a Server Component', () => {
  test('receives the Server Component output passed to it as children', async () => {
    const html = markup(await readDocument(await request('/panels/atlas'))())

    expect(html).toContain('<section aria-label="Activity"><button aria-expanded="true">Activity</button>')
    expect(html).toContain('<p id="activity">Atlas shipped the search redesign</p>')
    expect(html).toContain('<section aria-label="Detail"><button aria-expanded="true">Detail</button>')
    expect(html).toContain('<p id="detail">Atlas has four open tasks</p>')

    const flight = await (await request('/panels/atlas', { Accept: 'text/x-component' })).text()

    // The children arrive as the elements the Server Components rendered, not as code for the browser to run.
    expect(flight).toContain('["$","p",null,{"id":"activity-pending","children":"Loading activity"}]')
    expect(flight).toContain('["$","p",null,{"id":"activity","children":"Atlas shipped the search redesign"}]')
    expect(flight).toContain('["$","p",null,{"id":"detail","children":"Atlas has four open tasks"}]')
  })

  test('shows its Pending view while the children passed to it suspend', async () => {
    const detail = hold('/projects/atlas/detail')
    const read = readDocument(await request('/panels/atlas'))

    let html = markup(await read('id="detail-panel-pending"'))
    expect(html).not.toContain('Atlas has four open tasks')

    detail.succeed()
    html = markup(await read())

    expect(html).toContain('<p id="detail">Atlas has four open tasks</p>')
  })

  test('starts the children passed to it alongside its own loader', async () => {
    const status = hold('/projects/atlas/status')
    const activity = hold('/projects/atlas/activity')
    const read = readDocument(await request('/status/atlas'))

    // The activity's read arrives while the status's loader still waits for its own.
    await activity.arrived
    expect(upstream.requests('/projects/atlas/status')).toBe(1)

    activity.succeed()
    status.succeed()
    const html = markup(await read())

    expect(html).toContain('<p id="status">Atlas is on track</p>')
    expect(html).toContain('<p id="activity">Atlas shipped the search redesign</p>')
  })
})

describe('a managed component rendered by a client route', () => {
  test('receives the route’s children, and a managed component inside them receives only its own', async () => {
    const html = markup(await readDocument(await request('/notes'))())

    expect(html).toContain('<section aria-label="Notes"><button aria-expanded="true">Notes</button>')
    expect(html).toContain(
      '<section aria-label="Pinned"><button aria-expanded="true">Pinned</button><p id="pinned">Pinned by the server</p></section>',
    )
  })
})

describe('server-only modules', () => {
  const leakingRoutes = defineRoutes(leaks.map((leak, position) => route(`leak-${position}`, leak.route)))

  test('development loads them only in the RSC environment, even through a plain module', async () => {
    const app = await copyDevelopmentFixture(root)
    const server = await createServer({
      root: app,
      configFile: false,
      // Other suites' development servers share the package's dependency cache. This root bundles different ones.
      cacheDir: join(artifacts, 'server-components-cache'),
      logLevel: 'silent',
      resolve: { alias: sourceAliases },
      plugins: [waypoint({ routes: leakingRoutes })],
      server: { middlewareMode: true, hmr: false, watch: null },
    })

    try {
      const { client, ssr, rsc } = server.environments
      if (!client || !ssr || !isRunnableDevEnvironment(ssr) || !rsc || !isRunnableDevEnvironment(rsc)) {
        throw new Error('Expected runnable server environments')
      }

      const heading = await rsc.runner.import('/components/ProjectHeading.server.tsx')
      expect(heading).toHaveProperty('ProjectHeading')

      for (const leak of leaks) {
        const file = leak.clientFile

        await expect(ssr.runner.import(file)).rejects.toThrow(/Server-only module imported in the ssr environment/)
        await expect(ssr.runner.import(file)).rejects.toThrow(leak.module)
      }

      for (const file of ['/components/ProjectHeading.server.tsx', '/projects.server.ts']) {
        await expect(client.transformRequest(file)).rejects.toThrow(
          /Server-only module imported in the client environment/,
        )
      }
    } finally {
      await server.close()
      await rm(app, { recursive: true, force: true, maxRetries: 3 })
    }
  })

  test('a dependency’s own Node build still loads in SSR when its file name ends in .server.js', async () => {
    const app = await mkdtemp(join(artifacts, 'server-components-dependency-'))
    const sdk = join(app, 'node_modules', 'project-sdk')

    try {
      await mkdir(join(sdk, 'dist'), { recursive: true })
      await mkdir(join(app, 'routes'))

      const exports = { browser: './dist/index.client.js', default: './dist/index.server.js' }
      await writeFile(join(sdk, 'package.json'), JSON.stringify({ name: 'project-sdk', type: 'module', exports }))
      await writeFile(join(sdk, 'dist', 'index.server.js'), "export const build = 'Node'")
      await writeFile(join(sdk, 'dist', 'index.client.js'), "export const build = 'browser'")
      await writeFile(
        join(app, 'routes', 'home.tsx'),
        "import { build } from 'project-sdk'\n\nexport default function Home() {\n  return <p>{build}</p>\n}\n",
      )

      const builder = await createBuilder({
        root: app,
        configFile: false,
        logLevel: 'silent',
        resolve: { alias: sourceAliases },
        plugins: [waypoint({ routes: defineRoutes([index('./routes/home.tsx')]) })],
        build: { outDir: join(app, 'dist') },
      })

      await builder.buildApp()

      const { default: handle }: { default: Handler } = await import(
        pathToFileURL(join(app, 'dist', 'server.mjs')).href
      )
      expect(await (await handle(new Request('https://example.test/'))).text()).toContain('<p>Node</p>')
    } finally {
      await rm(app, { recursive: true, force: true, maxRetries: 3 })
    }
  })

  test.each(leaks)('a build fails when client code imports $reaches', async (leak) => {
    const output = await mkdtemp(join(artifacts, 'server-components-leak-'))

    try {
      const builder = await createBuilder({
        root,
        configFile: false,
        logLevel: 'silent',
        resolve: { alias: sourceAliases },
        plugins: [waypoint({ routes: defineRoutes([index(leak.route)]) })],
        build: { outDir: output },
      })

      const failure = await builder.buildApp().then(
        () => undefined,
        (error: unknown) => String(error),
      )

      expect(failure).toMatch(/Server-only module imported in the \w+ environment/)
      expect(failure).toMatch(leak.module)
    } finally {
      await rm(output, { recursive: true, force: true, maxRetries: 3 })
    }
  })
})
