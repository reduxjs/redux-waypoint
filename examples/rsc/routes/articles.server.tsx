import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

import { formatDate, listArticles, readingMinutes } from '../articles.server'

export function loader() {
  return { articles: listArticles() }
}

/** A Server Component. It renders on the server, and the browser receives only the list it rendered. */
export default function Articles({ data }: RouteProps<typeof import('./articles.server')>) {
  return (
    <ul>
      {data.articles.map((article) => (
        <li key={article.slug}>
          <Link to="/articles/:slug" params={{ slug: article.slug }}>
            {article.title}
          </Link>
          <br />
          <span className="meta">
            {article.author}, {formatDate(article.published)}, {readingMinutes(article.body)} min read
          </span>
        </li>
      ))}
    </ul>
  )
}
