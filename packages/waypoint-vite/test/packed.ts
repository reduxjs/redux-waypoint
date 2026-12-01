import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { cp, mkdir, mkdtemp, readFile, realpath, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const pkg = fileURLToPath(new URL('../', import.meta.url))
const root = await mkdtemp(join(tmpdir(), 'waypoint-vite-'))
try {
  const modules = join(root, 'node_modules')
  const installed = join(modules, '@reduxjs/waypoint-vite')
  await mkdir(installed, { recursive: true })
  const archive = await readFile(join(pkg, '.artifacts/package.tgz'))
  execFileSync('tar', ['--strip-components', '1', '-xzf', '-'], { cwd: installed, input: archive })

  // Supply only the dependencies declared by the packed build plugin, from the existing pnpm install.
  const manifest = JSON.parse(await readFile(join(installed, 'package.json'), 'utf8'))
  for (const name of Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies })) {
    const link = join(modules, name)
    await mkdir(dirname(link), { recursive: true })
    await symlink(await realpath(join(pkg, 'node_modules', name)), link, 'junction')
  }

  await cp(new URL('./fixtures/consumer.mts', import.meta.url), join(root, 'consumer.mts'))
  const tsc = fileURLToPath(new URL('bin/tsc', import.meta.resolve('typescript/package.json')))
  execFileSync(
    process.execPath,
    [tsc, '--noEmit', '--strict', '--skipLibCheck', '--module', 'NodeNext', 'consumer.mts'],
    { cwd: root, stdio: 'inherit' },
  )
  execFileSync(process.execPath, ['consumer.mts'], { cwd: root, stdio: 'inherit' })

  const browser = spawnSync(process.execPath, ['--conditions=browser', 'consumer.mts'], { cwd: root, encoding: 'utf8' })
  if (browser.error) throw browser.error
  assert.notEqual(browser.status, 0)
  assert.match(browser.stderr, /ERR_PACKAGE_PATH_NOT_EXPORTED/)
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 3 })
}
