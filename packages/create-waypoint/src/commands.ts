import { log } from '@clack/prompts'
import { execSync, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'

/** npm can inherit a parent pnpm script's user agent. Prefer the executable that actually launched us. */
export function packageManager(env: NodeJS.ProcessEnv) {
  const executable = basename(env.npm_execpath ?? '')
  if (/^npm(-cli)?(\.js|\.cmd)?$/.test(executable)) return 'npm'
  if (/^pnpm(\.cjs|\.js|\.exe|\.cmd)?$/.test(executable)) return 'pnpm'
  return env.npm_config_user_agent?.startsWith('pnpm/') ? 'pnpm' : 'npm'
}

type PackageManager = ReturnType<typeof packageManager>

function navigation(directory: string) {
  const destination = resolve(directory)
  const path = relative(process.cwd(), destination)
  if (!path) return

  const target = path.startsWith('-') ? `.${sep}${path}` : path
  if (/^[\w./-]+$/.test(target)) return `cd ${target}`

  if (process.platform === 'win32') {
    // cmd needs /d to change drives. Even inside double quotes, cmd and PowerShell expand different characters.
    if (isAbsolute(target) || !/^[\w.\\ '&()-]+$/.test(target)) {
      return `Open a terminal in "${destination}" and run`
    }
    return `cd "${target}"`
  }

  return `cd '${target.replaceAll("'", "'\\''")}'`
}

export function nextSteps(directory: string, manager: PackageManager, installed: boolean) {
  const steps = []
  const move = navigation(directory)
  if (move) steps.push(move)
  if (!installed) steps.push(`${manager} install`)
  steps.push(manager === 'pnpm' ? 'pnpm dev' : 'npm run dev')
  return steps.join('\n  ')
}

// Ask Git about the nearest existing parent before creating a directory or prompting to initialize it.
export function inRepository(root: string) {
  let cwd = root
  while (!existsSync(cwd)) {
    const parent = dirname(cwd)
    if (parent === cwd) {
      throw new Error(`Cannot access "${root}". Check that the drive or network share is available.`)
    }
    cwd = parent
  }

  try {
    execFileSync('git', ['rev-parse', '--git-dir'], { cwd, stdio: 'pipe' })
    return true
  } catch {
    return false
  }
}

export function initializeGit(root: string) {
  try {
    execFileSync('git', ['init'], { cwd: root, stdio: 'pipe' })
  } catch {
    log.warn('Could not initialize Git. You can run git init later.')
  }
}

export function installDependencies(root: string, manager: PackageManager) {
  try {
    // Run a fixed command so Windows can resolve npm.cmd and pnpm.cmd. The directory is never shell input.
    execSync(`${manager} install`, { cwd: root, stdio: 'inherit' })
    return true
  } catch {
    log.error('Installation failed. Your project files are still in place. To retry, run')
    return false
  }
}
