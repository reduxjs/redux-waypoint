import { setTimeout as delay } from 'node:timers/promises'

/**
 * The articles live in this server's memory. A real application would read them from a database or a CMS. The
 * `.server` suffix keeps this module, and the text of every article, out of the browser's JavaScript.
 */
export type Article = { slug: string; title: string; author: string; published: string; body: string }

const articles: Article[] = [
  {
    slug: 'server-components',
    title: 'What a Server Component sends',
    author: 'Ada',
    published: '2026-11-02',
    body: `A Server Component runs once, on the server, and sends the browser what it rendered. Its code, the modules it
imports and the data it reads stay behind.

That makes it a good home for work the browser doesn't need to repeat: reading from a database, formatting text, or
computing a value that never changes while the page is open.

The browser still needs JavaScript for anything that responds to the reader. Those parts are client components, and
they can sit inside the server's output.`,
  },
  {
    slug: 'client-components',
    title: 'Where client components fit',
    author: 'Grace',
    published: '2026-11-16',
    body: `A client component renders on the server for the first HTML and then hydrates in the browser, where it can
hold state and handle events.

In Waypoint, ordinary .tsx and .jsx components can use state and event handlers. A component in a .server.tsx or
.server.jsx file renders on the server. The filename tells the build where the component runs.

The article page renders the read checkbox directly. Its component keeps track of whether you've checked it while
you're reading this article.`,
  },
  {
    slug: 'composing-server-components',
    title: 'Composing Server Components',
    author: 'Hedy',
    published: '2026-11-30',
    body: `A Server Component can render other Server Components, like any React component. The byline above is one. Its
file ends in .server.tsx, the list of articles renders it too, and its date formatting never reaches the browser.

An async Server Component waits for its data where it renders. The articles below come from a slower query, so the
shelf around them shows a placeholder until they arrive, and the rest of the article doesn't wait.

The server passes the recommendations to the shelf as children. The shelf's button can hide and show those
children in the browser.`,
  },
]

export function listArticles(): Article[] {
  return structuredClone(articles)
}

export function findArticle(slug: string): Article | null {
  const article = articles.find((article) => article.slug === slug)
  return article ? structuredClone(article) : null
}

/** The other articles, after a short wait that stands in for a slower query, such as a recommendation service. */
export async function findMoreToRead(slug: string): Promise<Article[]> {
  await delay(500)

  return listArticles().filter((article) => article.slug !== slug)
}

/** Reading time at 200 words a minute, rounded up. */
export function readingMinutes(body: string): number {
  return Math.ceil(body.split(/\s+/).length / 200)
}

/** Split the stored text into paragraphs at blank lines, and join each paragraph's lines. */
export function paragraphs(body: string): string[] {
  return body.split(/\n\s*\n/).map((paragraph) => paragraph.replace(/\s*\n\s*/g, ' ').trim())
}

export function formatDate(isoDate: string): string {
  return new Intl.DateTimeFormat('en', { dateStyle: 'long', timeZone: 'UTC' }).format(new Date(isoDate))
}
