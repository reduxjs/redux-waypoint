import { listArticles } from '../articles.server'
import { ArticleList } from '../components/ArticleList.server'

export function loader() {
  return { articles: listArticles() }
}

/** A Server Component. It renders on the server, and the browser receives only the list it rendered. */
export default function Articles({ data }: Route.Props) {
  return <ArticleList articles={data.articles} />
}
