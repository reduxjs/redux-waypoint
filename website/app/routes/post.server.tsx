import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { Link, response } from '@reduxjs/waypoint'

import { publishedPosts } from '../blog/posts.server'
import Metadata from '../components/Metadata.server'
import PublicationDate from '../components/PublicationDate.server'

type Module = typeof import('./post.server')

export function loader({ params }: LoaderArgs) {
  const post = publishedPosts().find(({ slug }) => slug === params.slug)
  if (!post) return response({ post: null }, { status: 404 })

  return { post }
}

export default function BlogPost({ data }: RouteProps<Module>) {
  const { post } = data
  if (!post) {
    return (
      <div className="wrap blog-post">
        <title>Post not found | Redux Waypoint</title>
        <meta name="robots" content="noindex" />
        <Link to="/blog">Back to the blog</Link>
        <h1>Post not found</h1>
      </div>
    )
  }

  return (
    <article className="wrap blog-post">
      <Metadata
        path={`/blog/${encodeURIComponent(post.slug)}`}
        title={`${post.title} | Redux Waypoint`}
        description={post.description ?? post.title}
        article={post}
      />
      <Link to="/blog">Back to the blog</Link>
      <h1>{post.title}</h1>
      <p className="byline">
        <PublicationDate publishedAt={post.publishedAt} />
        {post.author && <> by {post.author}</>}
      </p>
      <div className="prose" dangerouslySetInnerHTML={{ __html: post.html }} />
    </article>
  )
}
