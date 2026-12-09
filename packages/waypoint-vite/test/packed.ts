import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readdir, readFile, realpath, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const packages = fileURLToPath(new URL('../../', import.meta.url))
const root = await mkdtemp(join(tmpdir(), 'waypoint-vite-'))
const app = join(root, 'application')
const modules = join(app, 'node_modules')
const packed = ['@reduxjs/waypoint', '@reduxjs/waypoint-vite']

try {
  // Install the two real npm artifacts. Supply only their declared dependencies from the
  // existing pnpm installation; the consumer has no workspace links or TS path aliases.
  const provided = new Set(packed)

  for (const name of packed) {
    const workspace = join(packages, name.slice('@reduxjs/'.length))
    const installed = join(modules, name)
    await mkdir(installed, { recursive: true })

    const archive = await readFile(join(workspace, '.artifacts/package.tgz'))
    execFileSync('tar', ['--strip-components', '1', '-xzf', '-'], { cwd: installed, input: archive })

    const manifest = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'))

    for (const dependency of Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies })) {
      if (provided.has(dependency)) continue

      const link = join(modules, dependency)
      await mkdir(dirname(link), { recursive: true })
      await symlink(await realpath(join(workspace, 'node_modules', dependency)), link, 'junction')
      provided.add(dependency)
    }
  }

  // The shared component fixtures check their props with valibot, which the application installs for itself.
  await symlink(
    await realpath(join(packages, 'waypoint-vite/node_modules/valibot')),
    join(modules, 'valibot'),
    'junction',
  )

  // Waypoint refers to RTK Query only in declarations, so applications without it load nothing new.
  const waypointDist = join(modules, '@reduxjs/waypoint/dist')
  for (const file of await readdir(waypointDist, { recursive: true })) {
    if (!file.endsWith('.mjs')) continue

    assert.doesNotMatch(await readFile(join(waypointDist, file), 'utf8'), /@reduxjs\/toolkit\/query/, file)
  }

  await cp(new URL('./fixtures/consumer.mts', import.meta.url), join(app, 'vite.config.mts'))
  await cp(new URL('./fixtures/packed-routes/', import.meta.url), join(app, 'routes'), { recursive: true })
  await cp(new URL('./fixtures/packed-store.ts', import.meta.url), join(app, 'packed-store.ts'))
  await cp(new URL('./fixtures/packed-middleware.server.ts', import.meta.url), join(app, 'packed-middleware.server.ts'))
  await cp(new URL('./fixtures/packed-queries/', import.meta.url), join(app, 'queries'), { recursive: true })

  // This app has no package.json, so NodeNext compiles its `.ts` files as CommonJS, which can't import the ESM-only
  // packages. An ESM copy checks the store's `apis` declarations as a NodeNext application sees them.
  await cp(new URL('./fixtures/packed-store.ts', import.meta.url), join(app, 'packed-store.nodenext.mts'))

  await cp(new URL('./fixtures/components/', import.meta.url), join(app, 'components'), { recursive: true })

  // An installed React package still declares its own boundary. The Server Component
  // combines that reference with a public Link that reads its framework-provided route location.
  const widget = join(modules, 'packed-widget')
  await mkdir(widget)
  await writeFile(
    join(widget, 'package.json'),
    JSON.stringify({
      name: 'packed-widget',
      type: 'module',
      exports: './index.js',
      peerDependencies: { react: '*' },
    }),
  )
  await writeFile(
    join(widget, 'index.js'),
    `
    'use client'
    import { createElement, useState } from 'react'
    export function Widget() {
      const [label] = useState('Installed widget')
      return createElement('strong', null, label)
    }
  `,
  )
  await writeFile(
    join(app, 'routes', 'detail.server.tsx'),
    `
    import { Link } from '@reduxjs/waypoint'
    import { Widget } from 'packed-widget'
    export default function Detail() {
      return <Link to="."><Widget /></Link>
    }
  `,
  )

  const tsc = fileURLToPath(new URL('bin/tsc', import.meta.resolve('typescript/package.json')))
  execFileSync(
    process.execPath,
    [
      tsc,
      '--declaration',
      '--emitDeclarationOnly',
      '--outDir',
      'types',
      '--strict',
      '--skipLibCheck',
      '--module',
      'NodeNext',
      'vite.config.mts',
      'packed-store.nodenext.mts',
    ],
    {
      cwd: app,
      stdio: 'inherit',
    },
  )

  // Check the shipped hydration sources and the RTK Query store and route as the consumer's browser compiler sees them.
  // Install normal consumer typings, including Node, so an accidental ambient leak is observable.
  for (const name of ['@types/react-dom', '@types/node']) {
    if (provided.has(name)) continue

    const devTypes = await realpath(join(packages, 'waypoint-vite/node_modules', name))
    await symlink(devTypes, join(modules, name), 'junction')
  }
  for (const file of ['packed-browser.mts', 'tsconfig.packed-browser.json']) {
    await cp(new URL('./fixtures/' + file, import.meta.url), join(app, file))
  }

  execFileSync(process.execPath, [tsc, '-p', 'tsconfig.packed-browser.json'], { cwd: app, stdio: 'inherit' })

  const browser = spawnSync(process.execPath, ['--conditions=browser', 'vite.config.mts'], {
    cwd: app,
    encoding: 'utf8',
  })

  if (browser.error) throw browser.error
  assert.notEqual(browser.status, 0)
  assert.match(browser.stderr, /ERR_PACKAGE_PATH_NOT_EXPORTED/)

  // The development server and the built handler answer the guarded route the same way. Only explicit mode configures
  // the application middleware, which marks each response after the route middleware answers.
  const checkGuarded = `
    async function checkGuarded(send, explicit) {
      for (const method of ['GET', 'HEAD']) {
        const denied = await send('/guarded', { method })
        assert.equal(denied.status, 401)
        assert.equal(denied.headers.get('x-packed-middleware'), explicit ? 'app' : null)
        assert.equal(await denied.text(), method === 'GET' ? 'packed-middleware-only' : '')

        const allowed = await send('/guarded', { method, headers: { 'x-packed-viewer': 'Ada' } })
        assert.equal(allowed.status, 200)
        assert.equal(allowed.headers.get('x-packed-middleware'), explicit ? 'app' : null)
        if (method === 'GET') assert.match(await allowed.text(), /Signed in as Ada/)
        else assert.equal(await allowed.text(), '')
      }
    }
  `

  const serve = `
    import assert from 'node:assert/strict'
    import { createServer } from 'vite'
    ${checkGuarded}
    const mode = process.argv[1]
    const server = await createServer({ mode, server: { host: '127.0.0.1', port: 0 }, logLevel: 'error' })
    try {
      await server.listen()
      const { port } = server.httpServer.address()
      const response = await fetch('http://127.0.0.1:' + port + '/', { signal: AbortSignal.timeout(15000) })
      assert.equal(response.status, 200)
      const detail = await fetch('http://127.0.0.1:' + port + '/detail', { signal: AbortSignal.timeout(15000) })
      assert.equal(detail.status, mode === 'explicit' ? 200 : 404)
      if (mode === 'explicit') assert.ok((await detail.text()).includes('<a href="/detail"><strong>Installed widget</strong></a>'))
      const summary = await fetch('http://127.0.0.1:' + port + '/summary', { signal: AbortSignal.timeout(15000) })
      assert.equal(summary.status, mode === 'explicit' ? 200 : 404)
      if (mode === 'explicit') assert.match(await summary.text(), /Selected from server, hook from server, archived packed-query-implementation-only/)
      const html = await response.text()
      assert.ok(html.includes('<strong>Badge 42</strong>'))
      assert.match(html, /<h1>Packed application<\\/h1>/)
      const send = (path, init) => fetch('http://127.0.0.1:' + port + path, { ...init, signal: AbortSignal.timeout(15000) })
      await checkGuarded(send, mode === 'explicit')
    } finally {
      await server.close()
    }
  `
  const modes = ['discovered', 'explicit']
  const vite = join(modules, 'vite/bin/vite.js')

  for (const mode of modes) {
    execFileSync(process.execPath, ['--input-type=module', '-e', serve, mode], {
      cwd: app,
      stdio: 'inherit',
      timeout: 20_000,
    })
    execFileSync(process.execPath, [vite, 'build', '--mode', mode, '--logLevel', 'error'], {
      cwd: app,
      stdio: 'inherit',
    })
    await rename(join(app, 'dist'), join(root, mode))
  }

  // Serve only the built artifacts after removing the sources and npm installation.
  await rm(app, { recursive: true, force: true, maxRetries: 3 })
  const render = `
    import assert from 'node:assert/strict'
    import { readdir, readFile } from 'node:fs/promises'
    import handle from './server.mjs'
    ${checkGuarded}
    const response = await handle(new Request('https://example.test/'))
    assert.equal(response.status, 200)
    const html = await response.text()
    assert.match(html, /<h1>Packed application<\\/h1>/)
    assert.ok(html.includes('<a href="/">Home</a>'))
    assert.ok(html.includes('<strong>Badge 42</strong>'))
    const detail = await handle(new Request('https://example.test/detail'))
    const explicit = process.argv[1] === 'explicit'
    assert.equal(detail.status, explicit ? 200 : 404)
    if (explicit) assert.ok((await detail.text()).includes('<a href="/detail"><strong>Installed widget</strong></a>'))
    const summary = await handle(new Request('https://example.test/summary'))
    assert.equal(summary.status, explicit ? 200 : 404)
    if (explicit) assert.match(await summary.text(), /Selected from server, hook from server, archived packed-query-implementation-only/)
    await checkGuarded((path, init) => handle(new Request('https://example.test' + path, init)), explicit)
    for (const asset of await readdir('client', { recursive: true })) {
      if (asset.endsWith('.js')) {
        assert.doesNotMatch(await readFile('./client/' + asset, 'utf8'), /packed-loader-only|packed-middleware-only|packed-query-implementation-only|component-loader-only|__vite-browser-external/)
      }
    }
    const css = html.match(/href="([^"]+\\.css)"/)?.[1]
    assert.ok(css, 'The document should link the route stylesheet')
    assert.match(await readFile('./client' + css, 'utf8'), /navy|#000080/i)
  `

  for (const mode of modes) {
    execFileSync(process.execPath, ['--input-type=module', '-e', render, mode], {
      cwd: join(root, mode),
      stdio: 'inherit',
    })
  }
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
}
