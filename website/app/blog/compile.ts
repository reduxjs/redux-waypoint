import type { BundledLanguage } from 'shiki'

import MarkdownIt from 'markdown-it'
import { basename } from 'node:path'
import { bundledLanguages, codeToHtml } from 'shiki'
import { parse } from 'yaml'
import { z } from 'zod'

import { codeStyle } from '../highlight'

const text = z.string().trim().min(1)
const frontMatter = z.object({
  title: text,
  publishedAt: z.iso.datetime({ offset: true, error: 'Expected an ISO 8601 timestamp with Z or a timezone offset' }),
  description: text.optional(),
  author: text.optional(),
})

const markdown = new MarkdownIt()

function isLanguage(name: string): name is BundledLanguage {
  return Object.hasOwn(bundledLanguages, name)
}

/** Only Shiki can supply raw HTML. MarkdownIt escapes author HTML and fences without a known language. */
async function render(source: string) {
  const tokens = markdown.parse(source, {})

  for (const token of tokens) {
    if (token.type !== 'fence') continue

    const lang = token.info.trim().split(/\s+/)[0]
    if (!lang || !isLanguage(lang)) continue

    token.content = await codeToHtml(token.content.replace(/\n$/, ''), { lang, ...codeStyle })
    token.type = 'html_block'
  }

  return markdown.renderer.render(tokens, markdown.options)
}

/** Compile each file into plain data so the deployed server never needs a Markdown parser or a filesystem. */
export async function compilePost(file: string, source: string) {
  const header = /^---[ \t]*\r?\n([\s\S]*?)^---[ \t]*(?:\r?\n|$)/m.exec(source)
  if (!header || header.index !== 0) throw new Error(`${file}: Expected YAML front matter between --- lines`)

  let fields: unknown
  try {
    fields = parse(header[1] ?? '')
  } catch (error) {
    throw new Error(`${file}: Invalid YAML front matter. ${error}`)
  }

  const result = frontMatter.safeParse(fields ?? {})
  if (!result.success) throw new Error(`${file}: ${z.prettifyError(result.error)}`)

  return {
    slug: basename(file, '.md'),
    ...result.data,
    timestamp: Date.parse(result.data.publishedAt),
    html: await render(source.slice(header[0].length)),
  }
}
