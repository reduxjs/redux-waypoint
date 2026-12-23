import type { Book } from '../snippets/books'

import { createHighlighterCore } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'

import { codeStyle } from '../highlight'
import books from '../snippets/books.tsx?raw'
import unread from '../snippets/unread.tsx?raw'
import store from '../store.ts?raw'
import experiment from './rendering/ReviewExperiment.tsx?raw'
import server from './rendering/reviews.server.ts?raw'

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
    ...codeStyle,
    tabindex: false,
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

// Separate the server loader from the views that render in the browser for this independent request.
const [loader, views] = __REVIEWS_EXCERPT__.split(/(?=export function Pending)/)
if (!loader || !views) throw new Error('Expected the Reviews loader and views')

const lookup = highlight(excerpt(server).replace('export ', '').replaceAll(': number', ''), 'tsx', {
  sleep: 'await sleep(delay)',
  result: 'reviews.get(bookId)',
})
const load = highlight(loader.trim().replace(': ComponentLoaderArgs<Inputs>', ''), 'tsx', {
  loader: 'loader(',
  lookup: 'getReviews(bookId, delay)',
})
const usage = highlight(excerpt(experiment).replace('return ', '').replace(' run={run} key={run}', ''), 'tsx', {
  usage: 'Reviews bookId={book.id} delay={delay}',
})
const view = highlight(views.replace(': Props', ''), 'tsx', {
  fallback: 'Pending()',
  pending: 'ReviewsSkeleton',
  reviews: 'data.reviews',
})

export function RenderingCode() {
  return (
    <div className="route-source">
      <div className="code-heading">
        <h3>
          <svg aria-hidden="true" viewBox="0 0 20 20">
            <rect x="2" y="2.5" width="16" height="6" rx="1.5" />
            <rect x="2" y="11.5" width="16" height="6" rx="1.5" />
            <path d="M5 5.5h1m-1 9h1" />
          </svg>
          Server
        </h3>
        <span>reviews.server.ts</span>
      </div>
      <div dangerouslySetInnerHTML={{ __html: lookup }} />
      <div className="code-file">components/Reviews.tsx</div>
      <div dangerouslySetInnerHTML={{ __html: load }} />

      <div className="code-heading">
        <h3>
          <svg aria-hidden="true" viewBox="0 0 20 20">
            <rect x="2" y="3" width="16" height="14" rx="2" />
            <path d="M2 7h16M5 5h.5" />
          </svg>
          Browser
        </h3>
        <span>Book page</span>
      </div>
      <div dangerouslySetInnerHTML={{ __html: usage }} />
      <div className="code-file">components/Reviews.tsx</div>
      <div dangerouslySetInnerHTML={{ __html: view }} />
    </div>
  )
}

const registration = highlight(excerpt(store), 'tsx')

export function StoreCode() {
  return <div dangerouslySetInnerHTML={{ __html: registration }} />
}
