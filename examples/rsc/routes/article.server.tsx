import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'
import { z } from 'zod'

import { findArticle, formatDate, paragraphs, readingMinutes } from '../articles.server'

type Module = typeof import('./article.server')

export const params = z.object({ slug: z.string() })

export function loader({ params }: LoaderArgs<Module>) {
  return { article: findArticle(params.slug) }
}

/**
 * A Server Component. Formatting the text and counting its words happen here, on the server. The browser receives
 * the finished paragraphs, and none of this module's code. The client route below it arrives through `children`.
 */
export default function Article({ data, children }: RouteProps<Module>) {
  const { article } = data

  if (!article) {
    return (
      <>
        <p>There's no article here.</p>
        <Link to="/">Back to the articles</Link>
      </>
    )
  }

  return (
    <article>
      <h2>{article.title}</h2>
      <p className="meta">
        {article.author}, {formatDate(article.published)}, {readingMinutes(article.body)} min read
      </p>
      {paragraphs(article.body).map((paragraph, index) => (
        // The paragraphs never change order, so a position identifies each one.
        <p key={index}>{paragraph}</p>
      ))}
      {children}
    </article>
  )
}
