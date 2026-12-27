import { confirm, isCancel, select, text } from '@clack/prompts'
import { parseArgs } from 'node:util'

import { inRepository } from './commands'
import { projectDirectory } from './project'
import { exampleOptions, templateDirectory, templateNames } from './templates'

export const help = `🧭 Redux Waypoint

  pnpm create @reduxjs/waypoint@latest [directory] [options]
  npm create @reduxjs/waypoint@latest [directory] -- [options]

Use . for the current directory. Defaults to my-app.

  -t, --template <name>  Choose a template (default: minimal)
  -y, --yes              Accept defaults without prompting
      --no-install       Skip installing dependencies
      --no-git           Skip Git initialization
      --help             Show this help
      --version          Print the CLI version

Available templates:
  ${templateNames.join('\n  ')}`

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
  if (values.template !== undefined) templateDirectory(values.template)

  return { ...values, directory: positionals[0] }
}

async function chooseTemplate() {
  const start = await select({
    message: 'How would you like to get started?',
    options: [
      { value: 'minimal', label: 'Minimal' },
      { value: 'example', label: 'Start from an example' },
    ],
  })
  if (isCancel(start) || start === 'minimal') return start

  return select({
    message: 'Which example would you like to use?',
    options: exampleOptions(),
    maxItems: 6,
  })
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
  const template = options.template ?? (prompt ? await chooseTemplate() : 'minimal')
  if (isCancel(template)) return

  const install =
    !options['no-install'] && (!prompt || (await confirm({ message: 'Install dependencies?', initialValue: true })))
  if (isCancel(install)) return

  const git =
    !options['no-git'] &&
    !inRepository(project.root) &&
    (!prompt || (await confirm({ message: 'Initialize a Git repository?', initialValue: true })))
  if (isCancel(git)) return

  return { ...project, template, install, git }
}
