import type { Article } from '../articles.server'

import { formatDate, readingMinutes } from '../articles.server'

/** A reusable Server Component. The list of articles and the article page both render it. */
export function Byline({ article }: { article: Article }) {
  return (
    <p className="meta">
      {article.author}, {formatDate(article.published)}, {readingMinutes(article.body)} min read
    </p>
  )
}
