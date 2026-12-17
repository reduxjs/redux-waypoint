import { createHighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'

import books from '../snippets/books.tsx?raw'
import reviews from '../snippets/Reviews.tsx?raw'
import unread from '../snippets/unread.tsx?raw'

const highlighter = await createHighlighterCore({
  engine: createJavaScriptRegexEngine(),
  langs: [import('shiki/langs/tsx.mjs'), import('shiki/langs/json.mjs')],
  themes: [import('shiki/themes/github-light-default.mjs'), import('shiki/themes/github-dark-default.mjs')],
})

function excerpt(source: string) {
  const code = source.split('// Excerpt')[1]?.split('// End')[0]?.trim()
  if (!code) throw new Error('Missing homepage code excerpt')

  return code
}

/** Give the walkthrough stable targets even when an expression spans several Shiki tokens. */
function highlight(code: string, lang: 'tsx' | 'json', expressions: Record<string, string> = {}) {
  const decorations = Object.entries(expressions).map(([name, expression]) => {
    const start = code.indexOf(expression)
    if (start < 0) throw new Error(`Missing expression in homepage example: ${expression}`)

    return { start, end: start + expression.length, properties: { 'data-expression': name } }
  })

  return highlighter.codeToHtml(code, {
    lang,
    decorations,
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

// Keep the route type in the checked module and show just the prop in the walkthrough.
const route = highlight(excerpt(books).replace(': RouteProps<Module>', ''), 'tsx', {
  loader: 'loader()',
  wait: 'await getBooks()',
  result: 'return',
  prop: 'data',
  map: 'data.books.map',
  title: 'book.title',
})

export function BooksCode({ result }: { result: string }) {
  return (
    <>
      <div className="route-source" dangerouslySetInnerHTML={{ __html: route }} />
      <div className="loader-result">
        <h3>
          Loader result
          <span className="waiting" aria-hidden="true">
            …
          </span>
        </h3>
        <div dangerouslySetInnerHTML={{ __html: highlight(result, 'json') }} />
      </div>
    </>
  )
}

const examples = {
  'routes/unread.tsx': highlight(excerpt(unread), 'tsx'),
  'components/Reviews.tsx': highlight(excerpt(reviews), 'tsx'),
}

export default function Code({ file }: { file: keyof typeof examples }) {
  return (
    <figure className="listing">
      <figcaption>{file}</figcaption>
      <div dangerouslySetInnerHTML={{ __html: examples[file] }} />
    </figure>
  )
}
