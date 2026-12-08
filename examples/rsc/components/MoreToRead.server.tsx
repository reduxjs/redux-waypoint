import { findMoreToRead } from '../articles.server'
import { ArticleList } from './ArticleList.server'

/**
 * An async Server Component. It suspends where it renders, so the nearest Pending view or Suspense boundary shows in
 * its place until its query answers.
 */
export async function MoreToRead({ slug }: { slug: string }) {
  return <ArticleList articles={await findMoreToRead(slug)} />
}
