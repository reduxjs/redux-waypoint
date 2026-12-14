# Managed component inputs

```tsx title="components/ProductCard.tsx" group="catalog"
import type { ComponentProps, LoaderArgs } from '@reduxjs/waypoint'

type Module = typeof import('./ProductCard')
type Inputs = { productId: string }

export function loader({ props }: LoaderArgs<Module, unknown, Inputs>) {
  if (props.productId !== 'tea') throw new Error('Unknown product')

  return { name: 'Green tea', price: 12 }
}

export default function ProductCard({ data }: ComponentProps<Module, Inputs>) {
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

```tsx title="routes/articles/[slug]/index.server.tsx" group="article"
import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { findArticle } from '../../../articles.server'
import ReadToggle from '../../../components/ReadToggle'

type Module = typeof import('./index.server')

export function loader({ params }: LoaderArgs<Module>) {
  if (!params.slug) throw new Error('Missing slug')

  return { article: findArticle(params.slug) }
}

export default function Article({ data }: RouteProps<Module>) {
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
