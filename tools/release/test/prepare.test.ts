import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test, vi } from 'vitest'

import { releaseBody } from '../body'
import { checkLockfile, gh, git } from '../commands'
import { main } from '../index'
import { publishReleasePR } from '../pull-request'
import { packageVersion, readPackages } from '../versions'

vi.mock('../commands', () => ({ gh: vi.fn(), git: vi.fn(), checkLockfile: vi.fn() }))

function localGit(...args: string[]) {
  return execFileSync('git', args, { encoding: 'utf8', stdio: 'pipe' }).trimEnd()
}

/** Exercise real branches, commits and file changes without network access or a maintainer's signing key. */
function workspace(version = '0.9.0') {
  const original = process.cwd()
  const directory = mkdtempSync(join(tmpdir(), 'waypoint-release-'))
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  onTestFinished(() => {
    process.chdir(original)
    rmSync(directory, { recursive: true, force: true })
    vi.restoreAllMocks()
    vi.resetAllMocks()
    vi.unstubAllEnvs()
  })
  process.chdir(directory)

  localGit('init', '-b', 'main')
  localGit('config', 'user.name', 'Maintainer')
  localGit('config', 'user.email', 'maintainer@example.com')
  localGit('config', 'commit.gpgsign', 'false')
  localGit('config', 'core.autocrlf', 'false')
  localGit('remote', 'add', 'origin', 'https://github.com/old/waypoint')

  for (const name of ['core', 'server']) {
    mkdirSync(`packages/${name}`, { recursive: true })
    writeFileSync(`packages/${name}/package.json`, JSON.stringify({ name, version }, null, 2) + '\n')
  }
  writeFileSync('CHANGELOG.md', '# Changelog\n')
  localGit('add', '.')
  localGit('commit', '-m', 'Start project')
  const previous = localGit('rev-parse', 'HEAD')
  localGit('commit', '--allow-empty', '-m', 'Update examples')
  const target = localGit('rev-parse', 'HEAD')

  const upstream = {
    main: target,
    tags: version === '0.0.0' ? [] : [`object\trefs/tags/v${version}`, `${previous}\trefs/tags/v${version}^{}`],
    branch: '',
    pr: '',
  }
  const sign = vi.fn()
  vi.mocked(git).mockImplementation((...args) => {
    if (args[0] === 'ls-remote') {
      if (args.includes('--heads')) return upstream.branch
      expect(args[1]).toBe('https://github.com/new/project.git')
      return [`${upstream.main}\trefs/heads/main`, ...upstream.tags].join('\n')
    }
    if (args[0] === 'commit') {
      expect(args).toContain('-S')
      sign()
      return localGit(...args.filter((arg) => arg !== '-S'))
    }
    if (args[0] === 'push') return ''
    return localGit(...args)
  })
  const createPR = vi.fn(() => 'https://github.com/new/project/pull/12')
  vi.mocked(gh).mockImplementation((command, action) => {
    if (command === 'repo') return JSON.stringify({ nameWithOwner: 'new/project', parent: null })
    if (command === 'api') return '[[]]'
    if (action === 'list') return upstream.pr
    if (action === 'create') return createPR()
    throw new Error(`Unexpected gh command: ${command} ${action}`)
  })

  vi.stubEnv('GITHUB_REPOSITORY', 'new/project')
  return { upstream, previous, target, sign, createPR, output: () => log.mock.calls.flat().join('\n') }
}

test('previews a release without changing files, refs, commits or GitHub', async () => {
  const { output, target } = workspace()
  localGit('switch', '--detach')
  localGit('commit', '--allow-empty', '-m', 'Local work outside main')
  const head = localGit('rev-parse', 'HEAD')
  await main(['minor', '--dry-run'])

  expect(output()).not.toContain('Local work outside main')
  expect(localGit('rev-parse', 'HEAD')).toBe(head)
  expect(output()).toContain('0.9.0 -> 0.10.0')
  expect(output()).toContain('.github/releases/0.10.0.md')
  expect(output()).toContain('CHANGELOG.md')
  expect(output()).toContain('## [0.10.0]')
  expect(output()).toContain('Update examples')
  expect(output()).toContain('## Highlights')
  expect(output()).toContain('new/project/compare/v0.9.0...v0.10.0')
  expect(localGit('status', '--porcelain')).toBe('')
  expect(localGit('show-ref')).toBe(`${target} refs/heads/main`)
  expect(checkLockfile).not.toHaveBeenCalled()
  expect(vi.mocked(git).mock.calls.some(([command]) => command === 'push')).toBe(false)
  expect(vi.mocked(gh).mock.calls.some(([, action]) => action === 'create')).toBe(false)
})

test('stages the initial release locally from a detached main commit and leaves the draft for editing', async () => {
  const { target, output, sign } = workspace('0.0.0')
  localGit('switch', '--detach')
  await main(['0.9.0'])

  expect(localGit('branch', '--show-current')).toBe('release/v0.9.0')
  expect(localGit('rev-parse', 'HEAD')).toBe(target)
  expect(localGit('diff', '--cached', '--name-only')).toBe(
    '.github/releases/0.9.0.md\nCHANGELOG.md\npackages/core/package.json\npackages/server/package.json',
  )
  expect(output()).toContain('pnpm release:publish')
  expect(sign).not.toHaveBeenCalled()
  expect(vi.mocked(git).mock.calls.some(([command]) => command === 'push')).toBe(false)
  expect(packageVersion(readPackages())).toBe('0.9.0')
  expect(readFileSync('CHANGELOG.md', 'utf8')).toContain('Initial public release of Redux Waypoint.')
  expect(vi.mocked(gh).mock.calls.map(([command, action]) => [command, action])).toEqual([
    ['repo', 'view'],
    ['pr', 'list'],
  ])
  expect(checkLockfile).toHaveBeenCalledOnce()
  expect(() => releaseBody('release/v0.9.0')).toThrow('authoring comments')
  expect(() => releaseBody('0.9.1')).toThrow('Expected all packages')
  writeFileSync('.github/releases/0.9.0.md', 'Welcome to Waypoint!\n')
  expect(releaseBody('release/v0.9.0')).toContain('Welcome to Waypoint!')
})

test('the initial release PR links both files without collecting pre-release history', async () => {
  const { sign } = workspace('0.0.0')
  await expect(main(['patch'])).rejects.toThrow('initial public release')
  await main(['0.9.0'])
  expect(() => publishReleasePR()).toThrow('authoring comments')
  expect(sign).not.toHaveBeenCalled()
  expect(vi.mocked(git).mock.calls.some(([command]) => command === 'push')).toBe(false)
  expect(vi.mocked(gh).mock.calls.some(([, action]) => action === 'create')).toBe(false)

  const notes = 'Welcome to Redux Waypoint!\n'
  writeFileSync('.github/releases/0.9.0.md', notes)
  expect(publishReleasePR()).toBe('https://github.com/new/project/pull/12')
  expect(sign).toHaveBeenCalledOnce()
  expect(localGit('show', 'HEAD:.github/releases/0.9.0.md')).toBe(notes.trimEnd())

  const commands = vi.mocked(gh).mock.calls
  expect(commands.some(([command]) => command === 'api')).toBe(false)
  const body = commands.at(-1)?.at(-1)
  expect(body).toContain('first public release')
  expect(body).toContain('new/project/blob/release/v0.9.0/CHANGELOG.md')
  expect(body).toContain('new/project/blob/release/v0.9.0/.github/releases/0.9.0.md')
})

test('a patch from a fork uses the revised changelog and leaves unrelated staged work out of the PR', async () => {
  const { target } = workspace()
  const fork = JSON.stringify({ nameWithOwner: 'person/fork', parent: { owner: { login: 'new' }, name: 'project' } })
  vi.mocked(gh).mockReturnValueOnce(fork)
  await main(['patch'])
  expect(localGit('rev-parse', 'HEAD')).toBe(target)
  expect(vi.mocked(git).mock.calls.some(([command]) => command === 'push')).toBe(false)
  expect(vi.mocked(gh).mock.calls.some(([, action]) => action === 'create')).toBe(false)

  const edited = readFileSync('CHANGELOG.md', 'utf8').replace('### Other Changes', '### Documentation')
  writeFileSync('CHANGELOG.md', edited)
  writeFileSync('unrelated.txt', 'Other work')
  localGit('add', 'unrelated.txt')
  vi.mocked(gh).mockReturnValueOnce(fork)
  publishReleasePR()

  expect(git).toHaveBeenCalledWith('push', '--set-upstream', 'origin', 'release/v0.9.1')
  expect(localGit('log', '-1', '--format=%s')).toBe('Release v0.9.1')
  expect(localGit('diff', '--name-only', 'HEAD^', 'HEAD')).toBe(
    'CHANGELOG.md\npackages/core/package.json\npackages/server/package.json',
  )
  expect(existsSync('.github/releases/0.9.1.md')).toBe(false)
  expect(localGit('diff', '--cached', '--name-only')).toBe('unrelated.txt')
  expect(localGit('show', 'HEAD:CHANGELOG.md')).toBe(edited.trimEnd())
  expect(releaseBody('0.9.1')).toContain('includes documentation')
  expect(gh).toHaveBeenLastCalledWith(
    'pr',
    'create',
    '--repo',
    'new/project',
    '--base',
    'main',
    '--head',
    'person:release/v0.9.1',
    '--title',
    'Release v0.9.1',
    '--body',
    expect.stringContaining(
      'includes documentation.\n\n[Changelog](https://github.com/person/fork/blob/release/v0.9.1/CHANGELOG.md)',
    ),
  )
})

test('an editorial patch preserves work written in advance and refuses to restart on an existing branch', async () => {
  const { upstream } = workspace()
  mkdirSync('.github/releases', { recursive: true })
  const path = '.github/releases/0.9.1.md'
  const notes = '## A closer look\n\nSome hand-authored text.\n'
  writeFileSync(path, notes)
  localGit('add', path)
  localGit('commit', '-m', 'Write release notes')
  upstream.main = localGit('rev-parse', 'HEAD')

  await main(['patch', '--notes'])
  expect(readFileSync(path, 'utf8')).toBe(notes)
  expect(releaseBody('0.9.1')).toContain(notes)
  await expect(main(['patch'])).rejects.toThrow('Commit or stash')

  localGit('commit', '-am', 'Save work')
  localGit('switch', 'main')
  await expect(main(['patch'])).rejects.toThrow('already exists')
})

test('stops before branching on stale main, conflicting tags, an open PR or a remote release branch', async () => {
  const { upstream, previous, target } = workspace()
  upstream.main = previous
  await expect(main(['patch'])).rejects.toThrow('latest commit')
  upstream.main = target
  upstream.tags.push(`${target}\trefs/tags/v0.9.1`)
  await expect(main(['patch'])).rejects.toThrow('v0.9.1')
  upstream.tags.pop()
  upstream.pr = 'https://github.com/new/project/pull/11'
  await expect(main(['patch'])).rejects.toThrow(upstream.pr)
  upstream.pr = ''
  upstream.branch = `${target}\trefs/heads/release/v0.9.1`
  await expect(main(['patch'])).rejects.toThrow('already exists')

  expect(localGit('branch', '--show-current')).toBe('main')
  expect(localGit('status', '--porcelain')).toBe('')
})

test('checks the push destination when origin fetches upstream and pushes to a fork', async () => {
  workspace()
  localGit('remote', 'set-url', '--push', 'origin', 'git@github.com:person/project.git')
  localGit('remote', 'add', 'upstream', 'https://github.com/old/waypoint')
  vi.mocked(gh).mockReturnValueOnce(JSON.stringify({ nameWithOwner: 'person/project', parent: null }))

  await main(['patch', '--notes'])
  expect(gh).toHaveBeenCalledWith('repo', 'view', 'git@github.com:person/project.git', '--json', 'nameWithOwner,parent')
  expect(git).toHaveBeenCalledWith(
    'ls-remote',
    '--heads',
    'https://github.com/person/project.git',
    'refs/heads/release/v0.9.1',
  )
  expect(readFileSync('.github/releases/0.9.1.md', 'utf8')).toContain('## Highlights')
})

test('refuses to branch if upstream moves while GitHub changes are collected', async () => {
  const { upstream, previous } = workspace()
  vi.mocked(gh)
    .mockReturnValueOnce(JSON.stringify({ nameWithOwner: 'new/project', parent: null }))
    .mockImplementationOnce(() => {
      upstream.main = previous
      return '[[]]'
    })

  await expect(main(['patch'])).rejects.toThrow('latest commit')
  expect(localGit('branch', '--show-current')).toBe('main')
})

test('rejects an incomplete changelog when another commit reached main before the release merged', async () => {
  const { target } = workspace()
  await main(['patch'])
  publishReleasePR()
  expect(releaseBody('release/v0.9.1', target)).toContain('includes 1 change')

  localGit('switch', 'main')
  localGit('commit', '--allow-empty', '-m', 'Land a late fix')
  const before = localGit('rev-parse', 'HEAD')
  localGit('merge', '--no-ff', '--no-edit', 'release/v0.9.1')

  expect(() => releaseBody('release/v0.9.1', before)).toThrow('Refresh the changelog')
})

test('previews the updated changelog from main while the PR is open and preserves editorial notes', async () => {
  const { upstream, output } = workspace()
  await main(['patch', '--notes'])
  const path = '.github/releases/0.9.1.md'
  const notes = 'A hand-written announcement.\n'
  writeFileSync(path, notes)
  publishReleasePR()
  upstream.pr = 'https://github.com/new/project/pull/12'

  localGit('switch', 'main')
  localGit('commit', '--allow-empty', '-m', 'Update the guide')
  upstream.main = localGit('rev-parse', 'HEAD')
  await main(['0.9.1', '--dry-run'])
  expect(output()).toContain('Update the guide')
  expect(output()).toContain('Update examples')
  expect(output()).toContain(`<!-- Changes through ${upstream.main} -->`)
  expect(localGit('status', '--porcelain')).toBe('')

  localGit('switch', 'release/v0.9.1')
  expect(() => releaseBody('0.9.1', upstream.main)).toThrow('Refresh the changelog')

  const [entry] = output().match(/^## \[0\.9\.1\][\s\S]*?^\[Compare changes\].*$/m) ?? []
  expect(entry).toBeDefined()
  writeFileSync('CHANGELOG.md', `# Changelog\n\n${entry}\n`)
  expect(readFileSync(path, 'utf8')).toBe(notes)
  expect(releaseBody('0.9.1', upstream.main)).toContain(notes)
})

test('a failed lockfile check keeps the local branch for recovery without committing or pushing', async () => {
  const { target } = workspace()
  vi.mocked(checkLockfile).mockImplementation(() => {
    throw new Error('Lockfile out of date')
  })

  await expect(main(['major'])).rejects.toThrow('Lockfile out of date')
  expect(localGit('branch', '--show-current')).toBe('release/v1.0.0')
  expect(localGit('rev-parse', 'HEAD')).toBe(target)
  expect(localGit('status', '--porcelain')).toContain('CHANGELOG.md')
  expect(vi.mocked(git).mock.calls.some(([command]) => command === 'push')).toBe(false)
})

test('a signing failure leaves the release staged without pushing or opening a PR', async () => {
  const { sign, target } = workspace()
  await main(['patch'])
  sign.mockImplementation(() => {
    throw new Error('Signing failed')
  })

  expect(() => publishReleasePR()).toThrow('Signing failed')
  expect(localGit('rev-parse', 'HEAD')).toBe(target)
  expect(localGit('diff', '--cached', '--name-only')).toContain('CHANGELOG.md')
  expect(vi.mocked(git).mock.calls.some(([command]) => command === 'push')).toBe(false)
  expect(vi.mocked(gh).mock.calls.some(([, action]) => action === 'create')).toBe(false)
})

test('publishing requires a prepared branch and rechecks the package versions and lockfile', async () => {
  const { sign } = workspace()
  expect(() => publishReleasePR()).toThrow('Run pnpm release first')
  await main(['patch'])

  vi.mocked(checkLockfile).mockImplementationOnce(() => {
    throw new Error('Lockfile out of date')
  })
  expect(() => publishReleasePR()).toThrow('Lockfile out of date')
  writeFileSync('packages/server/package.json', JSON.stringify({ name: 'server', version: '0.9.0' }))
  expect(() => publishReleasePR()).toThrow('Package versions differ')
  expect(sign).not.toHaveBeenCalled()
})

test('publishing refuses stale or conflicting releases without signing or pushing', async () => {
  const { upstream, sign, previous, target } = workspace()
  await main(['patch'])
  upstream.main = previous
  expect(() => publishReleasePR()).toThrow('Refresh the changelog')
  upstream.main = target

  upstream.pr = 'https://github.com/new/project/pull/12'
  expect(() => publishReleasePR()).toThrow(upstream.pr)
  upstream.pr = ''
  upstream.branch = `${previous}\trefs/heads/release/v0.9.1`
  expect(() => publishReleasePR()).toThrow('different commits')
  upstream.branch = ''
  upstream.tags.push(`${target}\trefs/tags/v0.9.1`)
  expect(() => publishReleasePR()).toThrow('must be greater')
  expect(sign).not.toHaveBeenCalled()
  expect(vi.mocked(git).mock.calls.some(([command]) => command === 'push')).toBe(false)
})

test('retrying after PR creation fails reuses the signed commit already on origin', async () => {
  const { upstream, sign, createPR } = workspace()
  await main(['patch'])
  createPR.mockImplementationOnce(() => {
    throw new Error('PR creation failed')
  })
  expect(() => publishReleasePR()).toThrow('PR creation failed')
  upstream.branch = `${localGit('rev-parse', 'HEAD')}\trefs/heads/release/v0.9.1`

  expect(publishReleasePR()).toBe('https://github.com/new/project/pull/12')
  expect(sign).toHaveBeenCalledOnce()
  expect(vi.mocked(git).mock.calls.filter(([command]) => command === 'push')).toHaveLength(1)
})

test('refuses to push unrelated commits made on a prepared release branch', async () => {
  const { createPR } = workspace()
  await main(['patch'])
  writeFileSync('unrelated.txt', 'Other work')
  localGit('add', 'unrelated.txt')
  localGit('commit', '-m', 'Other work', '--', 'unrelated.txt')

  expect(() => publishReleasePR()).toThrow('unrelated.txt')
  expect(vi.mocked(git).mock.calls.some(([command]) => command === 'push')).toBe(false)
  expect(createPR).not.toHaveBeenCalled()
})
