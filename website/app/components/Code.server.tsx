import { createHighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'

import books from '../snippets/books.tsx?raw'
import reviews from '../snippets/Reviews.tsx?raw'
import unread from '../snippets/unread.tsx?raw'

const highlighter = await createHighlighterCore({
  engine: createJavaScriptRegexEngine(),
  langs: [import('shiki/langs/tsx.mjs')],
  themes: [import('shiki/themes/github-light-default.mjs'), import('shiki/themes/github-dark-default.mjs')],
})

/** Highlight once per server module. The surrounding declarations only exist for the TypeScript check. */
function highlight(source: string) {
  const excerpt = source.split('// Excerpt')[1]?.split('// End')[0]?.trim()
  if (!excerpt) throw new Error('Missing homepage code excerpt')

  return highlighter.codeToHtml(excerpt, {
    lang: 'tsx',
    themes: { light: 'github-light-default', dark: 'github-dark-default' },
    defaultColor: false,
    tabindex: false,
    colorReplacements: {
      '#cf222e': '#613192',
      '#8250df': '#5440b0',
      '#953800': '#943830',
      '#ff7b72': '#d5baff',
    },
  })
}

const examples = {
  'routes/books.tsx': highlight(books),
  'routes/unread.tsx': highlight(unread),
  'components/Reviews.tsx': highlight(reviews),
}

export default function Code({ file }: { file: keyof typeof examples }) {
  return (
    <figure className="listing">
      <figcaption>{file}</figcaption>
      <div dangerouslySetInnerHTML={{ __html: examples[file] }} />
    </figure>
  )
}
