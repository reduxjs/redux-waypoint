import { confirm, isCancel, text } from '@clack/prompts'
import { parseArgs } from 'node:util'

import { inRepository } from './commands'
import { projectDirectory } from './project'

export const help = `🧭 Redux Waypoint

  pnpm create @reduxjs/waypoint@latest [directory] [options]
  npm create @reduxjs/waypoint@latest [directory] -- [options]

Use . for the current directory. Defaults to my-app.

  -t, --template <name>  Choose a template (minimal)
  -y, --yes              Accept defaults without prompting
      --no-install       Skip installing dependencies
      --no-git           Skip Git initialization
      --help             Show this help
      --version          Print the CLI version`

export function parseOptions(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      template: { type: 'string', short: 't' },
      yes: { type: 'boolean', short: 'y' },
      'no-install': { type: 'boolean' },
      'no-git': { type: 'boolean' },
      help: { type: 'boolean' },
      version: { type: 'boolean' },
    },
  })

  if (positionals.length > 1) throw new Error('Specify a single project directory.')
  const template = values.template ?? 'minimal'
  if (template !== 'minimal') throw new Error(`Unknown template "${template}". Choose minimal.`)

  return { ...values, template, directory: positionals[0] }
}

/** Resolve all prompts before creating anything so cancellation leaves the filesystem untouched. */
export async function projectOptions(options: ReturnType<typeof parseOptions>, interactive: boolean) {
  const prompt = interactive && !options.yes
  const defaultName = 'my-app'
  const directory =
    options.directory ??
    (prompt
      ? await text({
          message: 'Where should we create your project?',
          placeholder: defaultName,
          defaultValue: defaultName,
        })
      : defaultName)
  if (isCancel(directory)) return

  const project = projectDirectory(directory)
  const install =
    !options['no-install'] && (!prompt || (await confirm({ message: 'Install dependencies?', initialValue: true })))
  if (isCancel(install)) return

  const git =
    !options['no-git'] &&
    !inRepository(project.root) &&
    (!prompt || (await confirm({ message: 'Initialize a Git repository?', initialValue: true })))
  if (isCancel(git)) return

  return { ...project, template: options.template, install, git }
}
