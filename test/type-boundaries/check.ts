import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { checkEditor } from './editor.ts'
import { tsc, withConsumer } from './stage.ts'

/** Compiler failures are controls. Require a diagnostic from the file and operation under test. */
function compile(directory: string, args: string[], expectedError?: RegExp) {
  const result = spawnSync(process.execPath, [tsc, ...args, '--pretty', 'false'], {
    cwd: directory,
    encoding: 'utf8',
    timeout: 60_000,
  })

  if (result.error) throw result.error
  const output = (result.stdout + result.stderr).replaceAll('\\', '/')

  if (expectedError) {
    assert.ok(result.status && result.status > 0, output)
    assert.match(output, expectedError)
  } else {
    assert.equal(result.status, 0, output)
  }

  return output
}

/** The same explicit annotations must compile before discovery and after the generated file is included. */
async function checkAuthoring(directory: string) {
  compile(directory, ['-p', 'authoring/tsconfig.fallback.json'])
  compile(directory, ['-p', 'authoring'])
  compile(directory, ['-p', 'authoring', '--module', 'NodeNext', '--moduleResolution', 'NodeNext'])

  const files = compile(directory, ['-p', 'authoring', '--listFilesOnly'])
  assert.doesNotMatch(files, /node_modules\/(?:@types\/node|waypoint-probe-db)\//)

  // A rename can leave a dangling import until discovery runs again. Check the file itself, then the app
  // with the preset's normal skipLibCheck setting. An unlisted file must keep its safe defaults in both.
  const path = join(directory, 'authoring/waypoint.d.ts')
  const original = await readFile(path, 'utf8')
  await writeFile(
    path,
    original + "\ndeclare module './deleted.js' { namespace Route { type Module = typeof import('./deleted.js') } }\n",
  )
  const stale = compile(directory, ['-p', 'authoring'], /waypoint.d.ts.*TS2307:.*deleted/)
  assert.equal(stale.match(/error TS\d+:/g)?.length, 1, stale)
  compile(directory, ['-p', 'authoring', '--skipLibCheck'])
  await writeFile(path, original)
}

/** Change the component files while the committed declarations stay fixed, as in an editor without Vite. */
async function checkInputEdits(directory: string) {
  const project = join(directory, 'authoring')
  const declarations = join(project, 'waypoint.d.ts')
  const original = await readFile(declarations, 'utf8')
  const badge = join(project, 'components/badge.tsx')
  const card = join(project, 'components/card.tsx')
  const preview = join(project, 'components/preview.tsx')

  // Badge had no inputs at generation time. Card had an exported interface.
  await writeFile(
    badge,
    `export type Inputs = { count: number }

     export function loader({ props }: Component.LoaderArgs<Inputs>) {
       return { total: props.count.toFixed() }
     }

     export function select(_state: unknown, { props, loaderData }: Component.SelectArgs<typeof loader, Inputs>) {
       return { label: props.count + loaderData.total }
     }

     export default function Badge({ count, data }: Component.Props<typeof loader, Inputs>) {
       return <small>{count.toFixed()} {data.label.toUpperCase()}</small>
     }`,
  )
  await writeFile(
    card,
    `type OldInputs = { productId: string }

     export function loader({ props }: Component.LoaderArgs<OldInputs>) {
       // @ts-expect-error The removed field cannot come back through an explicit annotation.
       void props.productId
       return { title: 'Card' }
     }

     export default function Card({ data }: Component.Props<typeof loader, OldInputs>) {
       return <span>{data.title}</span>
     }`,
  )
  await writeFile(
    join(project, 'callers.tsx'),
    `import Badge from './components/badge.js'
     import Card from './components/card.js'

     void <Badge count={1} />
     // @ts-expect-error Newly declared inputs are required.
     void <Badge />
     // @ts-expect-error Injected props are still reserved.
     void <Badge count={1} data={{ label: 'injected' }} />
     void <Card />
     // @ts-expect-error Removed inputs are no longer accepted.
     void <Card productId="1" />`,
  )
  compile(directory, ['-p', 'authoring'])

  // The original exports and stale explicit arguments must both yield to a changed interface.
  await writeFile(card, 'export interface Inputs { quantity: number }\n' + (await readFile(card, 'utf8')))
  await writeFile(
    join(project, 'callers.tsx'),
    `import Card from './components/card.js'
     import Preview from './components/preview.jsx'

     void <Card quantity={2} />
     // @ts-expect-error The previous input is gone.
     void <Card productId="1" />
     void <Preview productId="1" available />
     // @ts-expect-error Shared type edits also reach JSX through a re-export.
     void <Preview productId="1" />`,
  )
  await writeFile(
    join(project, 'components/shared.ts'),
    'export type Inputs = { productId: string; available: boolean }',
  )
  compile(directory, ['-p', 'authoring', '--module', 'NodeNext', '--moduleResolution', 'NodeNext'])

  const badgeSource = await readFile(badge, 'utf8')
  await writeFile(badge, badgeSource.replace('count: number', 'count: number; retry: boolean'))
  compile(directory, ['-p', 'authoring'], /badge.tsx.*Remove .*retry.* from the caller inputs/)
  await writeFile(badge, badgeSource)

  // Removing an export list leaves a dangling type import until the next typegen.
  await writeFile(preview, (await readFile(preview, 'utf8')).replace("export type { Inputs } from './shared.js'", ''))
  compile(directory, ['-p', 'authoring'], /waypoint.d.ts.*has no exported member 'Inputs'/)
  const stale = compile(directory, ['-p', 'authoring', '--skipLibCheck'], /preview.tsx.*Run waypoint typegen/)
  assert.doesNotMatch(stale, /Invalid<any>/)
  assert.equal(await readFile(declarations, 'utf8'), original)
}

async function checkCompiler(directory: string) {
  await checkAuthoring(directory)
  await checkInputEdits(directory)

  compile(directory, ['-p', 'browser'], /error TS6305:/)
  compile(directory, ['-b'])
  compile(directory, ['-p', 'browser/tsconfig.react-form.json'])

  compile(directory, [
    '-p',
    'browser',
    '--jsx',
    'react-jsxdev',
    '--noEmit',
    '--tsBuildInfoFile',
    'dist/browser-dev.tsbuildinfo',
  ])

  // Check the advice developers actually see at the failing expression in a packed application.
  const invalid = compile(directory, ['-p', 'controls/tsconfig.invalid-modules.json'], /error TS/)
  assert.match(invalid, /Property 'title'.*Return a record synchronously from select/)
  assert.match(invalid, /Property 'id'.*Return a plain record from every loader branch/)
  assert.match(invalid, /Property 'toFixed'.*type 'string'/)
  assert.match(invalid, /missing.*Declare caller inputs as a JSON object/)
  assert.match(invalid, /Property 'trim'.*readonly string\[\]/)
  assert.match(invalid, /Use ActionArgs and narrow the raw params and search/)
  assert.match(invalid, /Invalid route template.*users\/:user-id.*Use whole parameter segments/)
  assert.match(invalid, /Invalid route template.*files\/\*\/edit.*final \* for a splat/)
  assert.match(invalid, /Property 'count'.*Await request.unwrap\(\) for data or return request.then/)
  assert.match(invalid, /managed component selector.*routeData.*SelectArgs/i)
  assert.match(invalid, /Include waypoint\.d\.ts for route IDs/)
  assert.equal(invalid.match(/error TS\d+:/g)?.length, 11, invalid)

  const browser = compile(directory, ['-p', 'browser', '--listFilesOnly'])

  assert.match(browser, /node_modules\/@reduxjs\/waypoint\/dist\/index\.d\.mts/)
  assert.match(browser, /dist\/server\/project\.d\.ts/)
  assert.doesNotMatch(browser, /node_modules\/(?:@types\/node|waypoint-probe-db)\//)

  // The session middleware and key come from a module that imports the driver. The route's declaration names neither.
  const declaration = await readFile(join(directory, 'dist/server/project.d.ts'), 'utf8')
  assert.match(declaration, /\bmiddleware: RequestMiddleware<Module>\[\]/)
  assert.match(declaration, /\bactions: \{\s+rename: (?:import\("@reduxjs\/waypoint"\)\.)?Action</)
  assert.match(declaration, /ResponseRecord<[^]*?"issues", 422>/)
  assert.doesNotMatch(declaration, /waypoint-probe-db|\.\/session|@standard-schema/)

  // A loader's response() result names Waypoint's public type in the route's declaration.
  const report = await readFile(join(directory, 'dist/server/report.d.ts'), 'utf8')
  assert.match(report, /\bResponseRecord<\{\s+title: null;\s+\}(?:, "title"(?:, number)?)?>/)
  assert.match(report, /(?:import\("@reduxjs\/waypoint"\)\.)?ResponseRecord\b/)
  assert.doesNotMatch(report, /undici|\/dist\/|modules\/response/)

  const view = await readFile(join(directory, 'dist/browser/project.js'), 'utf8')
  assert.match(view, /@reduxjs\/waypoint\/jsx-runtime/)
  assert.doesNotMatch(view, /\.\.\/server\/|waypoint-probe-db|node:/)

  // An ordinary type import of a named driver result can bring its ambient types into every browser file.
  compile(directory, ['-p', 'controls/tsconfig.raw.json'])
  const leaking = compile(directory, ['-p', 'controls/tsconfig.raw.json', '--listFilesOnly'])
  assert.match(leaking, /node_modules\/waypoint-probe-db\//)
  assert.match(leaking, /node_modules\/@types\/node\//)

  const raw = await readFile(join(directory, 'dist/server/raw.d.ts'), 'utf8')
  const projected = await readFile(join(directory, 'dist/server/projected.d.ts'), 'utf8')

  assert.match(raw, /waypoint-probe-db/)
  assert.match(raw, /\bBuffer\b/)
  assert.doesNotMatch(projected, /waypoint-probe-db|\bBuffer\b|\bany\b/)
  assert.match(projected, /Uint8Array/)

  // In isolation a bare Buffer takes a different path: no driver imports its declaration.
  // The control checks for the resulting loss of field type with the application's skipLibCheck setting.
  compile(directory, ['-p', 'controls/tsconfig.buffer.json'])

  // A tsconfig assigns one environment to a whole file, including all of its exports.
  compile(directory, ['-p', 'server', '--emitDeclarationOnly', 'false', '--outDir', 'dist/ssr-js'])
  const colocated = await readFile(join(directory, 'dist/ssr-js/project.js'), 'utf8')

  assert.match(colocated, /export function loader\(/)
  assert.match(colocated, /export default function Project\(/)
  assert.match(colocated, /from ['"]waypoint-probe-db['"]/)

  execFileSync(process.execPath, ['dist/ssr-js/run.js'], { cwd: directory, stdio: 'inherit' })
  compile(
    directory,
    ['-p', 'controls/tsconfig.colocated.json'],
    /server\/project\.tsx\(.*error TS2307:.*waypoint-probe-db/,
  )
  compile(directory, ['-p', 'controls/tsconfig.nodenext.json'], /server\/projected\.ts\(.*error TS2835:/)

  // Native Node ESM accepts emitted .js specifiers. Applications targeting a bundler can keep extensionless sources.
  const helper = join(directory, 'server/projected.ts')
  const original = await readFile(helper, 'utf8')
  await writeFile(helper, original.replace(/from '(\.\/(?:raw|structural))'/g, "from '$1.js'"))
  compile(directory, ['-p', 'controls/tsconfig.nodenext.json'])
  await writeFile(helper, original)

  const route = join(directory, 'server/project.tsx')
  const source = await readFile(route, 'utf8')
  assert.ok(source.includes('revision: 1'))

  await writeFile(route, source.replace('revision: 1', 'version: 1'))
  const changed = compile(directory, ['-b'], /browser\/project\.tsx\(.*error TS2339: Property 'revision'/)

  assert.equal(changed.match(/error TS\d+:/g)?.length, 1, changed)
}

function checkReactConditions(directory: string) {
  const inspect = "console.log(typeof (await import('react-dom/server')).renderToReadableStream)"
  const ssr = execFileSync(process.execPath, ['--input-type=module', '-e', inspect], {
    cwd: directory,
    encoding: 'utf8',
  })

  assert.equal(ssr.trim(), 'function')

  const rsc = spawnSync(process.execPath, ['--conditions=react-server', '--input-type=module', '-e', inspect], {
    cwd: directory,
    encoding: 'utf8',
  })

  if (rsc.error) throw rsc.error
  assert.notEqual(rsc.status, 0)
  assert.match(rsc.stderr, /react-dom\/server is not supported in React Server Components/i)
}

await withConsumer(async (directory) => {
  await checkCompiler(directory)
  checkReactConditions(directory)
  console.log(
    'Packed consumer: project references, declaration isolation, export conditions and incremental diagnostics passed.',
  )
})

await withConsumer(async (directory) => {
  await checkEditor(directory, tsc)
  console.log('Native editor: clean inference, unsaved edits, source navigation and browser lint controls passed.')
})
