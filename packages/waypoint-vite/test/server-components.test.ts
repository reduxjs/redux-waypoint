import { mkdir, mkdtemp, readdir, readFile, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createBuilder } from 'vite'
import { afterAll, afterEach, beforeAll, describe, expect, test } from 'vitest'

import { defineRoutes, index, layout, route } from '../../waypoint/src/index'
import { readDocument } from '../../waypoint/test/helpers/async'
import { waypoint } from '../src'
import { sourceAliases } from './source-aliases'
import { createUpstream } from './upstream'

type Handler = (request: Request) => Promise<Response>

const root = fileURLToPath(new URL('./fixtures/server-components/', import.meta.url))
const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))

const upstream = createUpstream({
  '/projects/atlas/activity': 'Atlas shipped the search redesign',
})
const hold = upstream.hold

const routes = defineRoutes([
  layout('./routes/shell.tsx', [
    index('./routes/projects.server.tsx'),
    route('projects/:id', './routes/project.server.tsx'),
    route('summary/:id', './routes/summary.server.tsx'),
  ]),
])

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

  test('streams into the Suspense boundary a Server Component renders around it', async () => {
    const activity = hold('/projects/atlas/activity')
    const read = readDocument(await request('/projects/atlas'))

    let html = markup(await read('id="activity-pending"'))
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
