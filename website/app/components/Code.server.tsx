import type { Book } from '../snippets/books'

import { createHighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'

import books from '../snippets/books.tsx?raw'
import unread from '../snippets/unread.tsx?raw'
import book from './rendering/Book.server.tsx?raw'

declare const __REVIEWS_EXCERPT__: string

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

  if (lang === 'json') {
    // Removing the last book also removes the comma after the preceding object.
    const comma = code.lastIndexOf(',\n')
    if (comma >= 0) decorations.push({ start: comma, end: comma + 1, properties: { 'data-expression': 'separator' } })
  }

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
const routes = {
  books: highlight(excerpt(books).replace(': RouteProps<Module>', ''), 'tsx', {
    loader: 'loader()',
    wait: 'await getBooks()',
    result: 'return',
    prop: 'data',
    map: 'data.books.map',
    title: 'book.title',
  }),
  unread: highlight(excerpt(unread).replace(': Props', ''), 'tsx', {
    loader: 'loader()',
    wait: 'getUnreadBooks()',
    action: 'markRead: action',
    handler: 'handler',
    save: 'markBookAsRead',
    input: 'input.id',
    prop: 'data',
    map: 'data.books.map',
    form: 'actions.markRead',
    field: 'value={id} />',
  }),
}

export function BooksCode({ file, books }: { file: keyof typeof routes; books: Book[] }) {
  // Keep one object per line so each input can be traced to its list item.
  const rows = books.map(({ id, title }) => `    { "id": ${id}, "title": ${JSON.stringify(title)} }`)
  const result = `{\n  "books": [\n${rows.join(',\n')}\n  ]\n}`
  const ids = Object.fromEntries(books.map(({ id }) => [`id-${id}`, `"id": ${id}`]))

  return (
    <>
      <div className="route-source" dangerouslySetInnerHTML={{ __html: routes[file] }} />
      <div className="loader-result">
        <h3>
          Loader result
          <span className="waiting" aria-hidden="true">
            …
          </span>
        </h3>
        <div dangerouslySetInnerHTML={{ __html: highlight(result, 'json', file === 'unread' ? ids : {}) }} />
      </div>
    </>
  )
}

// The walkthrough decides when to mount Reviews. Show the page composition without that timing wrapper.
const parent = highlight(excerpt(book).replace(': { book: BookRecord }', '').replace('ReviewsSlot', 'Reviews'), 'tsx', {
  book: 'Book(',
  details: 'BookDetails',
  save: 'SaveButton',
  usage: 'Reviews bookId={book.id}',
})

const managed = highlight(
  __REVIEWS_EXCERPT__.replace(': ComponentLoaderArgs<Inputs>', '').replace(': Props', ''),
  'tsx',
  {
    loader: 'loader(',
    lookup: 'getReviews',
    id: 'props.bookId',
    pending: 'Pending()',
    skeleton: 'ReviewsSkeleton',
    prop: 'data',
    list: 'ReviewsList',
    reviews: 'data.reviews',
  },
)

export function RenderingCode() {
  return (
    <div className="route-source">
      <div dangerouslySetInnerHTML={{ __html: parent }} />
      <div className="route-file">components/Reviews.tsx</div>
      <div dangerouslySetInnerHTML={{ __html: managed }} />
    </div>
  )
}
