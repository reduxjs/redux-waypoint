import { confirm, isCancel, select, text } from '@clack/prompts'
import { execFileSync, execSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { PassThrough } from 'node:stream'
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'

import { nextSteps, packageManager } from '../src/commands'
import { parseOptions, projectOptions } from '../src/options'

vi.mock('@clack/prompts', { spy: true })

beforeEach(() => {
  const original = process.cwd()
  const directory = mkdtempSync(join(tmpdir(), 'waypoint-prompts-'))
  process.chdir(directory)
  onTestFinished(() => {
    process.chdir(original)
    rmSync(directory, { recursive: true, force: true })
    vi.resetAllMocks()
  })
})

test('offers a directory and defaults both confirmations to yes', async () => {
  vi.mocked(text).mockResolvedValue('my-app')
  vi.mocked(select).mockResolvedValue('minimal')
  vi.mocked(confirm).mockResolvedValue(true)

  const project = await projectOptions(parseOptions([]), true)
  expect(text).toHaveBeenCalledWith(expect.objectContaining({ defaultValue: 'my-app' }))
  expect(select).toHaveBeenCalledExactlyOnceWith({
    message: 'How would you like to get started?',
    options: [
      { value: 'minimal', label: 'Minimal' },
      { value: 'example', label: 'Start from an example' },
    ],
  })
  expect(vi.mocked(confirm).mock.calls).toEqual([
    [{ message: 'Install dependencies?', initialValue: true }],
    [{ message: 'Initialize a Git repository?', initialValue: true }],
  ])
  expect(project).toMatchObject({ directory: 'my-app', template: 'minimal', install: true, git: true })
  expect(existsSync('my-app')).toBe(false)
})

test('offers examples between the directory and installation questions', async () => {
  vi.mocked(text).mockResolvedValue('app')
  vi.mocked(select).mockResolvedValueOnce('example').mockResolvedValueOnce('basic')
  vi.mocked(confirm).mockResolvedValue(false)

  expect(await projectOptions(parseOptions([]), true)).toMatchObject({ directory: 'app', template: 'basic' })
  expect(text).toHaveBeenCalledBefore(vi.mocked(select))
  expect(select).toHaveBeenCalledTimes(2)
  expect(select).toHaveBeenNthCalledWith(
    2,
    expect.objectContaining({
      message: 'Which example would you like to use?',
      options: expect.arrayContaining([
        expect.objectContaining({ value: 'basic', label: 'Todo list', hint: expect.stringContaining('Redux') }),
      ]),
    }),
  )
  expect(select).toHaveBeenCalledBefore(vi.mocked(confirm))
})

test('explicit answers skip just their own questions', async () => {
  vi.mocked(confirm).mockResolvedValue(false)
  const project = await projectOptions(parseOptions(['app', '--no-install', '--template=minimal']), true)
  expect(text).not.toHaveBeenCalled()
  expect(select).not.toHaveBeenCalled()
  expect(confirm).toHaveBeenCalledExactlyOnceWith({ message: 'Initialize a Git repository?', initialValue: true })
  expect(project).toMatchObject({ directory: 'app', install: false, git: false })
})

test.each([
  { args: ['--yes'], interactive: true, install: true, git: true },
  { args: ['-y', '-t', 'minimal'], interactive: true, install: true, git: true },
  { args: ['--yes', '--no-install', '--no-git'], interactive: true, install: false, git: false },
  { args: [], interactive: false, install: true, git: true },
])(
  'uses defaults and overrides without prompts for $args (interactive: $interactive)',
  async ({ args, interactive, install, git }) => {
    expect(await projectOptions(parseOptions(args), interactive)).toMatchObject({
      directory: 'my-app',
      template: 'minimal',
      install,
      git,
    })
    expect(text).not.toHaveBeenCalled()
    expect(select).not.toHaveBeenCalled()
    expect(confirm).not.toHaveBeenCalled()
  },
)

test.each([
  { args: ['-t', 'storefront', '--yes'], interactive: true, template: 'storefront' },
  { args: ['--template', 'forms'], interactive: false, template: 'forms' },
  { args: ['--template=basic', '--no-install', '--no-git'], interactive: true, template: 'basic' },
])('uses the explicit template $template without either selection prompt', async ({ args, interactive, template }) => {
  expect(await projectOptions(parseOptions(['app', ...args]), interactive)).toMatchObject({ template })
  expect(select).not.toHaveBeenCalled()
})

test.each(['directory', 'template', 'example', 'install', 'git'])(
  'cancellation at the %s question leaves no project',
  async (step) => {
    const cancel = await text({ message: 'Cancel', signal: AbortSignal.abort(), output: new PassThrough() })
    if (!isCancel(cancel)) throw new Error('Expected the aborted prompt to be cancelled.')
    vi.mocked(text).mockResolvedValue(step === 'directory' ? cancel : 'app')
    vi.mocked(select)
      .mockResolvedValueOnce(step === 'template' ? cancel : step === 'example' ? 'example' : 'minimal')
      .mockResolvedValueOnce(cancel)
    vi.mocked(confirm)
      .mockResolvedValueOnce(step === 'install' ? cancel : true)
      .mockResolvedValueOnce(cancel)
    expect(await projectOptions(parseOptions([]), true)).toBeUndefined()
    if (step === 'template' || step === 'example') expect(confirm).not.toHaveBeenCalled()
    expect(existsSync('app')).toBe(false)
  },
)

test.each([['--template', 'unknown'], ['-t'], ['one', 'two'], ['--unknown']])(
  'rejects invalid arguments starting with %s',
  (...args) => {
    expect(() => parseOptions(args)).toThrow()
  },
)

test('prints only the remaining commands for the invoking package manager', () => {
  expect(packageManager({})).toBe('npm')
  expect(packageManager({ npm_execpath: '/bin/npm-cli.js', npm_config_user_agent: 'pnpm/12' })).toBe('npm')
  expect(packageManager({ npm_execpath: '/bin/pnpm.cjs', npm_config_user_agent: 'npm/11' })).toBe('pnpm')
  const npm = packageManager({ npm_config_user_agent: 'npm/11.1.0 node/v24.20.0 win32 x64' })
  const pnpm = packageManager({ npm_config_user_agent: 'pnpm/12.23.0 npm/? node/? linux x64' })
  expect(nextSteps('.', npm, true)).toBe('npm run dev')
  expect(nextSteps('my-app', npm, false)).toBe('cd my-app\n  npm install\n  npm run dev')
  expect(nextSteps('app', pnpm, true)).toBe('cd app\n  pnpm dev')
  expect(nextSteps('.', pnpm, false)).toBe('pnpm install\n  pnpm dev')
})

const windows = process.platform === 'win32'

test.each([
  'My App',
  '-demo',
  "Sam's App & Co",
  join('parent', 'nested app'),
  ...(windows ? [] : ['literal\\backslash', 'say "hello"', '$(echo expanded) `pwd` $HOME; *']),
])('the suggested cd reaches %s in the system shell', (directory) => {
  mkdirSync(directory, { recursive: true })
  const [command] = nextSteps(directory, 'pnpm', true).split('\n')
  const output = execSync(`${command} && ${windows ? 'cd' : 'pwd'}`, { encoding: 'utf8' })

  expect(realpathSync.native(output.trim())).toBe(realpathSync.native(directory))
})

test.runIf(windows)('the same command works in PowerShell', () => {
  const directory = "Sam's App & Co"
  mkdirSync(directory)
  const [command] = nextSteps(directory, 'npm', true).split('\n')
  const output = execFileSync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-Command', `${command}; (Get-Location).Path`],
    { encoding: 'utf8' },
  )

  // PowerShell can expand the 8.3 alias in the Windows temporary directory.
  expect(realpathSync.native(output.trim())).toBe(realpathSync.native(directory))
})

test.runIf(windows)('gives explicit directions for drive changes and paths expanded by either Windows shell', () => {
  const otherDrive = process.cwd().toUpperCase().startsWith('C:') ? 'D:' : 'C:'
  for (const directory of [otherDrive + '\\app', '%TEMP%', 'app!name!', '$project', 'app[1]', '`app']) {
    expect(nextSteps(directory, 'pnpm', true)).toBe(`Open a terminal in "${resolve(directory)}" and run\n  pnpm dev`)
  }
})
