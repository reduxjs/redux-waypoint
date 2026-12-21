# Managed component inputs

```tsx title="components/ProductCard.tsx" group="catalog" component
export type Inputs = { productId: string }

export function loader({ props }: Component.LoaderArgs) {
  if (props.productId !== 'tea') throw new Error('Unknown product')

  return { name: 'Green tea', price: 12 }
}

export default function ProductCard({ data }: Component.Props) {
  return (
    <p>
      {data.name} costs {data.price.toFixed(2)}
    </p>
  )
}
```

```tsx title="routes/catalog.tsx" group="catalog"
import ProductCard from '../components/ProductCard'

export default function Catalog() {
  return <ProductCard productId="tea" />
}

// @ts-expect-error The caller must provide a string ID.
const wrongId = <ProductCard productId={123} />

// @ts-expect-error Only Waypoint supplies the loader's data.
const forgedData = <ProductCard productId="tea" data={{ name: 'Green tea', price: 0 }} />
```

# Interactive components inside a Server Component

```ts title="articles.server.ts" group="article"
export function findArticle(slug: string) {
  return { slug, title: process.env.ARTICLE_TITLE ?? 'Making tea' }
}
```

```tsx title="components/ReadToggle.tsx" group="article"
import { useState } from 'react'

export default function ReadToggle() {
  const [read, setRead] = useState(false)

  return (
    <label>
      <input type="checkbox" checked={read} onChange={(event) => setRead(event.currentTarget.checked)} />
      Mark as read
    </label>
  )
}
```

```tsx title="routes/articles/[slug]/index.server.tsx" group="article" route
import { findArticle } from '../../../articles.server'
import ReadToggle from '../../../components/ReadToggle'

export function loader({ params }: Route.LoaderArgs) {
  if (!params.slug) throw new Error('Missing slug')

  return { article: findArticle(params.slug) }
}

export default function Article({ data }: Route.Props) {
  // @ts-expect-error Node globals belong in the separate data module.
  process.cwd()

  return (
    <article>
      <h1>{data.article.title}</h1>
      <ReadToggle key={data.article.slug} />
    </article>
  )
}
```
