import type { RouteProps } from '@reduxjs/waypoint'

import { Link } from '@reduxjs/waypoint'

import { publishedPosts } from '../blog/posts.server'
import Metadata from '../components/Metadata.server'
import PublicationDate from '../components/PublicationDate.server'

type Module = typeof import('./blog.server')

export function loader() {
  const posts = publishedPosts().map(({ slug, title, publishedAt, description }) => ({
    slug,
    title,
    publishedAt,
    description,
  }))

  return { posts }
}

export default function Blog({ data }: RouteProps<Module>) {
  return (
    <>
      <Metadata
        path="/blog"
        title="Blog | Redux Waypoint"
        description="Release announcements, development updates, and technical articles from the Redux Waypoint team."
      />
      <div className="blog-heading">
        <h1 className="wrap">Blog</h1>
      </div>
      <div className="wrap blog-index">
        {data.posts.length === 0 && <p>There are no posts yet. Check back for updates on Redux Waypoint.</p>}
        {data.posts.map(({ slug, title, publishedAt, description }) => (
          <article key={slug}>
            <PublicationDate publishedAt={publishedAt} />
            <div>
              <h2>
                <Link to="/blog/:slug" params={{ slug }}>
                  {title}
                </Link>
              </h2>
              {description && <p>{description}</p>}
            </div>
          </article>
        ))}
      </div>
    </>
  )
}
