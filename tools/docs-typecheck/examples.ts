import MarkdownIt from 'markdown-it'
import { globSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'

const markdown = new MarkdownIt('commonmark')

export interface ExampleFile {
  name: string
  code: string
  page: string
  fenceLine: number
  columnOffsets: number[]
  checkpoint?: string
}

export type Example = ExampleFile[]

/** Only interpret our own options. Keep quoted captions and highlights containing spaces intact. */
function metadata(info: string, location: string) {
  const [language, ...options] = info.match(/(?:[\w-]+=)?(?:"[^"]*"|'[^']*'|\/[^/]*\/|\S+)(?=\s|$)/g) ?? []
  if (!language || !['ts', 'typescript', 'tsx'].includes(language.toLowerCase())) return

  if (options.includes('no-check')) return
  if (options.some((value) => value.startsWith('no-check='))) {
    throw new Error(`${location}: Use no-check without a value.`)
  }

  function option(key: string) {
    const matches = options.filter((value) => value === key || value.startsWith(key + '='))
    const [first, duplicate] = matches
    if (!first) return

    const value = first.slice(key.length + 1).replace(/^(['"])(.*)\1$/, '$2')
    if (duplicate || !value.trim() || /["']/.test(value)) {
      throw new Error(`${location}: Expected one nonempty ${key} value.`)
    }

    return value
  }

  const group = option('group')
  const title = option('title')
  const extension = language.toLowerCase() === 'tsx' ? '.tsx' : '.ts'
  // A plain Starlight caption can still be used when the file doesn't need a name.
  const name = title && /[./\\]/.test(title) ? title : 'example' + extension
  const invalidPath = name.split('/').some((part) => {
    return !/^[\w$.[\] -]+$/.test(part) || /[. ]$/.test(part) || part.toLowerCase() === 'node_modules'
  })
  if (invalidPath || !name.endsWith(extension)) {
    throw new Error(`${location}: Expected a relative ${extension} filename, received "${name}".`)
  }

  const checkpoint = option('checkpoint')
  if (checkpoint && (group || title !== name || !/^[a-z0-9-]+$/.test(checkpoint))) {
    throw new Error(`${location}: Use a checkpoint slug with a filename and no group.`)
  }
  return { group, name, checkpoint }
}

/** Groups are local to one page. Each ungrouped fence gets its own TypeScript project, even for ambient declarations. */
export function pageExamples(page: string, source: string): Example[] {
  const lines = source.split(/\r\n?|\n/)
  const groups = new Map<string | number, Example>()

  function collect(text: string, offset: number) {
    for (const token of markdown.parse(text, {})) {
      if (!token.map) continue

      const fenceLine = offset + token.map[0] + 1
      const location = `${page}:${fenceLine}`

      if (token.type === 'html_block' && token.content.trimStart().startsWith('<!-- typecheck\n')) {
        const comment = token.content.trim().split('\n')
        if (comment.pop() !== '-->') {
          throw new Error(`${location}: Close the typecheck comment with --> on its own line.`)
        }

        collect(comment.slice(1).join('\n'), fenceLine)
        continue
      }

      if (token.type !== 'fence') continue

      const options = metadata(token.info, location)
      if (!options) continue

      const key = options.checkpoint
        ? 'checkpoint:' + options.checkpoint
        : options.group
          ? 'group:' + options.group
          : fenceLine
      const files: Example = groups.get(key) ?? []
      if (!options.checkpoint && files.some((file) => file.name === options.name)) {
        throw new Error(`${location}: Duplicate file "${options.name}" in group "${options.group}".`)
      }

      // Markdown strips indentation and blockquote markers. Restore them when reporting compiler columns.
      const columnOffsets = token.content.split('\n').map((line, index) => {
        const original = lines[fenceLine + index] ?? ''
        return line && original.endsWith(line) ? original.length - line.length : 0
      })

      files.push({
        ...(options.checkpoint && { checkpoint: options.checkpoint }),
        name: options.name,
        code: token.content,
        page,
        fenceLine,
        columnOffsets,
      })
      groups.set(key, files)
    }
  }

  collect(source, 0)
  return [...groups.values()]
}

export function readExamples(directory: string): Example[] {
  const paths = globSync('**/*.md', { cwd: directory, exclude: ['**/node_modules/**'] })

  return paths.sort().flatMap((path) => {
    const page = join(directory, path)
    return pageExamples(relative(process.cwd(), page), readFileSync(page, 'utf8'))
  })
}
