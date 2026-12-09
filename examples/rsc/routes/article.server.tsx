import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { Link, response } from '@reduxjs/waypoint'
import { z } from 'zod'

import { findArticle, paragraphs } from '../articles.server'
import { Byline } from '../components/Byline.server'
import { MoreToRead } from '../components/MoreToRead.server'
import Shelf from '../components/Shelf'

type Module = typeof import('./article.server')

export const params = z.object({ slug: z.string() })

export function loader({ params }: LoaderArgs<Module>) {
  const article = findArticle(params.slug)
  if (!article) return response({ article: null }, { status: 404 })

  return { article }
}

/**
 * A Server Component. Splitting the text into paragraphs happens here, and the byline formats the date and counts the
 * words, all on the server. The browser receives the finished paragraphs, and none of this module's code. The client
 * route below it arrives through `children`.
 *
 * The shelf at the end is a managed component, filled with the output of an async Server Component. Until that output
 * arrives, the shelf shows its Pending view, and the rest of the article doesn't wait for it.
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
      <Byline article={article} />
      {paragraphs(article.body).map((paragraph, index) => (
        // The paragraphs never change order, so a position identifies each one.
        <p key={index}>{paragraph}</p>
      ))}
      {children}
      <Shelf title="More to read">
        <MoreToRead slug={article.slug} />
      </Shelf>
    </article>
  )
}
