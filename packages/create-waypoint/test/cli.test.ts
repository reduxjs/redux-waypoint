import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, globSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { valid } from 'semver'
import { expect, onTestFinished, test } from 'vitest'
import { parse } from 'yaml'

import pkg from '../package.json' with { type: 'json' }
import { exampleOptions } from '../src/templates'
import { templateSources } from '../template-sources'
import { environment } from './environment'

function fixture() {
  const cwd = mkdtempSync(join(tmpdir(), 'waypoint-cli-'))
  onTestFinished(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 3 }))

  function run(args: string[], env: NodeJS.ProcessEnv = {}) {
    const cli = join(import.meta.dirname, '..', pkg.bin['create-waypoint'])
    const result = spawnSync(process.execPath, [cli, ...args], {
      cwd,
      encoding: 'utf8',
      timeout: 5000,
      env: { ...environment, npm_config_user_agent: 'pnpm/12', ...env },
    })
    if (result.error) throw result.error
    return { status: result.status, output: result.stdout + result.stderr }
  }
  return { cwd, run }
}

test('help and version do not create a project', () => {
  const { cwd, run } = fixture()
  expect(run(['--help']).output).toContain('npm create @reduxjs/waypoint@latest [directory] -- [options]')
  expect(run(['--version']).output.trim()).toBe(pkg.version)
  expect(readdirSync(cwd)).toEqual([])
})

test('creates an installable Minimal project in an empty directory with spaces without prompting', () => {
  const { cwd, run } = fixture()
  const root = join(cwd, 'My App')
  mkdirSync(root)
  const { status, output } = run(['My App', '--no-install', '--no-git'])
  expect(status, output).toBe(0)
  const cd = process.platform === 'win32' ? 'cd "My App"' : "cd 'My App'"
  expect(output).toContain(`${cd}\n  pnpm install\n  pnpm dev`)
  expect(readdirSync(root).sort()).toEqual([
    '.gitignore',
    'package.json',
    'routes',
    'routes.ts',
    'tsconfig.json',
    'tsconfig.node.json',
    'vite.config.ts',
    'waypoint.d.ts',
  ])
  expect(readFileSync(join(root, '.gitignore'), 'utf8')).toContain('node_modules/')
  expect(readFileSync(join(root, 'routes/home.tsx'), 'utf8')).toContain('Hello, Waypoint!')
  const app = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))
  expect(app.name).toBe('my-app')
  expect(app.scripts).toEqual({ dev: 'vite', typecheck: 'tsc -b', build: 'vite build', start: 'waypoint-server' })

  const dependencies = { ...app.dependencies, ...app.devDependencies }
  expect(dependencies).not.toHaveProperty(pkg.name)

  // The Toolkit preview is pinned to a tarball in the catalog until 2.18 ships.
  const { catalog } = parse(readFileSync(new URL('../../../pnpm-workspace.yaml', import.meta.url), 'utf8'))
  expect(dependencies['@reduxjs/toolkit']).toBe(catalog['@reduxjs/toolkit'])

  for (const [name, range] of Object.entries<string>(dependencies)) {
    if (name !== '@reduxjs/toolkit') expect(valid(range)).toBeTruthy()
  }
  for (const name of ['waypoint', 'waypoint-vite', 'waypoint-server']) {
    expect(dependencies['@reduxjs/' + name]).toBe(pkg.version)
  }
})

test('accepts the current directory with a fresh repository and skips nested initialization', () => {
  const { cwd, run } = fixture()
  execFileSync('git', ['init'], { cwd, stdio: 'pipe' })
  writeFileSync(join(cwd, '.git', 'marker'), 'keep')
  const result = run(['.', '--yes', '--no-install'])
  expect(result.status, result.output).toBe(0)
  expect(result.output).not.toContain('cd ')
  expect(readFileSync(join(cwd, '.git', 'marker'), 'utf8')).toBe('keep')
  expect(run(['packages/app', '-y', '--no-install']).status).toBe(0)
  expect(existsSync(join(cwd, 'packages/app/.git'))).toBe(false)
})

test('initializes Git without staging or committing files', () => {
  const { cwd, run } = fixture()
  const result = run(['.', '--yes', '--no-install'])
  expect(result.status, result.output).toBe(0)
  expect(existsSync(join(cwd, '.git'))).toBe(true)
  expect(execFileSync('git', ['ls-files'], { cwd, encoding: 'utf8' })).toBe('')
  expect(spawnSync('git', ['rev-parse', '--verify', 'HEAD'], { cwd }).status).not.toBe(0)
})

test('stops before creating files when even the filesystem root is unavailable', () => {
  const { cwd, run } = fixture()
  const result = run(['missing/app', '--yes', '--no-install'], {
    NODE_OPTIONS: '--import=' + new URL('./unavailable-root.ts', import.meta.url).href,
  })

  expect(result.status).toBe(1)
  expect(result.output).toContain('Cannot access')
  expect(result.output).toContain(join('missing', 'app'))
  expect(readdirSync(cwd)).toEqual([])
})

test('creates missing parents even when Git is unavailable', () => {
  const { cwd, run } = fixture()
  const result = run(['new/packages/app', '--yes', '--no-install'], { PATH: cwd })

  expect(result.status, result.output).toBe(0)
  expect(result.output).toContain('Could not initialize Git')
  expect(existsSync(join(cwd, 'new/packages/app/package.json'))).toBe(true)
})

test('protects existing content even with --yes', () => {
  const { cwd, run } = fixture()
  const file = join(cwd, 'package.json')
  writeFileSync(file, 'keep')
  for (const directory of ['.', 'package.json', 'node_modules', '!!!', ' ']) {
    expect(run([directory, '--yes', '--no-install']).status).toBe(1)
  }
  expect(readdirSync(cwd)).toEqual(['package.json'])
  expect(readFileSync(file, 'utf8')).toBe('keep')
})

test('an unavailable installer leaves the project and shows a retry command', () => {
  const { cwd, run } = fixture()
  const result = run(['app', '--yes', '--no-git'], { PATH: cwd, npm_config_user_agent: 'npm/11' })
  expect(result.status).toBe(1)
  expect(result.output).toContain('Installation failed')
  expect(result.output).toContain('cd app\n  npm install\n  npm run dev')
  expect(result.output).not.toContain('app is ready')
  expect(existsSync(join(cwd, 'app/package.json'))).toBe(true)
})

test('rejects unknown templates and paths before writing any files', () => {
  const { cwd, run } = fixture()
  for (const name of ['../basic', '..\\forms', 'forms/../basic', '/tmp/app', 'constructor', 'unknown']) {
    const { status, output } = run(['app', '--template', name, '--yes', '--no-install'])
    expect(status, output).toBe(1)
    expect(output).toContain('Unknown template')
    expect(output).toContain('minimal')
    expect(output).toContain('managed-components')
  }
  expect(readdirSync(cwd)).toEqual([])
})

const examples = join(import.meta.dirname, '../../../examples')
const { catalog }: { catalog: Record<string, string> } = parse(
  readFileSync(join(examples, '../pnpm-workspace.yaml'), 'utf8'),
)
const names = globSync('*/package.json', { cwd: examples }).map(dirname).sort()

test('every runnable example appears in the picker and the CLI help', () => {
  const { run } = fixture()
  const help = run(['--help']).output
  const choices = exampleOptions()
  expect(choices.map(({ value }) => value).sort()).toEqual(names)
  for (const name of names) expect(help).toContain(`  ${name}\n`)
})

test.each(names)('creates %s with its application files and public dependencies before installation', (name) => {
  const { cwd, run } = fixture()
  const { status, output } = run(['my-app', '--template', name, '--yes', '--no-install', '--no-git'])
  expect(status, output).toBe(0)

  const source = join(examples, name)
  const app = join(cwd, 'my-app')
  // Compare against the example itself, independently of the builder's file selection.
  const tracked = execFileSync('git', ['ls-files', '-z', '--', '.'], { cwd: source, encoding: 'utf8' })
  const files = tracked
    .split('\0')
    .filter(
      (file) => file && !file.startsWith('checkpoints/') && !['README.md', '.gitignore', 'package.json'].includes(file),
    )
  const generated = readdirSync(app, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(app, join(entry.parentPath, entry.name)).replaceAll('\\', '/'))
  expect(generated.sort()).toEqual([...files, 'package.json', '.gitignore'].sort())
  for (const file of files) {
    const expected = readFileSync(join(source, file))
    expect(readFileSync(join(app, file)).equals(expected), file).toBe(true)
  }
  expect(readFileSync(join(app, '.gitignore'), 'utf8')).toContain('node_modules/')

  const original = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
  const manifest = JSON.parse(readFileSync(join(app, 'package.json'), 'utf8'))
  expect(manifest.name).toBe('my-app')
  expect(manifest.scripts).toEqual(original.scripts)
  for (const field of ['dependencies', 'devDependencies']) {
    expect(Object.keys(manifest[field])).toEqual(Object.keys(original[field]))
    for (const [dependency, version] of Object.entries(original[field])) {
      const expected = version === 'workspace:*' ? pkg.version : catalog[dependency]
      expect(manifest[field][dependency]).toBe(expected)
      expect(valid(expected)).toBeTruthy()
    }
  }
})

test('a new example is discovered without collecting local builds, caches, or tests', () => {
  const { cwd } = fixture()
  const root = join(cwd, 'new-example')
  for (const file of [
    'package.json',
    'routes/home.tsx',
    'public/logo.svg',
    'node_modules/dependency/index.ts',
    'dist/output.ts',
    'coverage/script.ts',
    'test/fixture.ts',
    '.work/app/routes.ts',
    'routes/home.test.tsx',
    'routes/.cache/home.ts',
    'public/.env',
    'vitest.config.ts',
  ]) {
    mkdirSync(dirname(join(root, file)), { recursive: true })
    writeFileSync(join(root, file), '')
  }
  mkdirSync(join(cwd, 'not-an-app'))
  const applications = templateSources(cwd)
  expect(applications.map(({ name }) => name)).toEqual(['minimal', 'new-example'])
  expect(applications.find(({ name }) => name === 'new-example')?.files.sort()).toEqual([
    'public/logo.svg',
    'routes/home.tsx',
  ])
})
