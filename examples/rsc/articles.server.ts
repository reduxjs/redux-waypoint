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

In Waypoint, an ordinary route file is a client component. A route file ending in .server.tsx is a Server Component.
Neither needs a directive at the top of the file.

A layout can be a client component that wraps Server Components, and a Server Component route can render a client
child route through its children.`,
  },
]

export function listArticles(): Article[] {
  return structuredClone(articles)
}

export function findArticle(slug: string): Article | null {
  const article = articles.find((article) => article.slug === slug)
  return article ? structuredClone(article) : null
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
