import type { Article } from '../articles.server'

import { Link } from '@reduxjs/waypoint'

import { Byline } from './Byline.server'

/** Each link is a client component, and this Server Component passes it the title to show. */
export function ArticleList({ articles }: { articles: Article[] }) {
  return (
    <ul>
      {articles.map((article) => (
        <li key={article.slug}>
          <Link to="/articles/:slug" params={{ slug: article.slug }}>
            {article.title}
          </Link>
          <Byline article={article} />
        </li>
      ))}
    </ul>
  )
}
