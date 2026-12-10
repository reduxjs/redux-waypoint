import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { Link, response } from '@reduxjs/waypoint'
import { Suspense } from 'react'
import { z } from 'zod'

import { findArticle, paragraphs } from '../../../articles.server'
import { Byline } from '../../../components/Byline.server'
import { MoreToRead } from '../../../components/MoreToRead.server'
import ReadToggle from '../../../components/ReadToggle'
import Shelf from '../../../components/Shelf'

type Module = typeof import('./index.server')

export const params = z.object({ slug: z.string() })

export function loader({ params }: LoaderArgs<Module>) {
  const article = findArticle(params.slug)
  if (!article) return response({ article: null }, { status: 404 })

  return { article }
}

/** The article renders on the server. The toggle and shelf hydrate inside it. */
export default function Article({ data }: RouteProps<Module>) {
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
      <Byline article={article} />
      {paragraphs(article.body).map((paragraph, index) => (
        // The paragraphs never change order, so a position identifies each one.
        <p key={index}>{paragraph}</p>
      ))}
      <ReadToggle key={article.slug} />
      <Shelf title="More to read">
        <Suspense fallback={<p className="meta">Finding more to read…</p>}>
          <MoreToRead slug={article.slug} />
        </Suspense>
      </Shelf>
    </article>
  )
}
