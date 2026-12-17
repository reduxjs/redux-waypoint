import { site, siteName, socialMeta } from '../../shared/metadata'

type MetadataProps = {
  title: string
  description: string
  path: string
  article?: { publishedAt: string; author?: string | undefined }
}

export default function Metadata({ title, description, path, article }: MetadataProps) {
  const canonical = new URL(path, site).href

  return (
    <>
      <title>{title}</title>
      <meta name="description" content={description} />
      <meta name="robots" content={import.meta.env.WAYPOINT_PREVIEW ? 'noindex' : 'max-image-preview:large'} />
      <link rel="canonical" href={canonical} />
      <meta property="og:type" content={article ? 'article' : 'website'} />
      <meta property="og:site_name" content={siteName} />
      <meta property="og:url" content={canonical} />
      <meta property="og:locale" content="en_US" />
      <meta property="og:title" content={title} />
      <meta property="og:description" content={description} />
      {article && <meta property="article:published_time" content={article.publishedAt} />}
      {article?.author && <meta property="article:author" content={article.author} />}
      <meta name="twitter:card" content="summary_large_image" />
      {socialMeta(title, description).map((attrs) => (
        <meta key={attrs.name ?? attrs.property} {...attrs} />
      ))}
    </>
  )
}
