# Separate examples

```ts
const value: string = 'hello'
```

```typescript
const value: number = 42
```

```tsx
export default function Products() {
  return <h1>Products</h1>
}
```

<!-- typecheck
```ts group="products" title="globals.d.ts"
declare const quantity: number
```
-->

```ts group="products" title="math.ts" {1} "no-check"
quantity.toFixed()

// @ts-expect-error The declaration in this group gives quantity a numeric type.
quantity.toUpperCase()
```

```ts
// @ts-expect-error The supporting declaration belongs to a different example.
quantity.toFixed()
```

```ts no-check
const products = await getProducts()
```

```sh
pnpm install
```

```json
{ "example": true }
```

```css
body {
  color: red;
}
```

```ts
// @ts-expect-error The Vite plugin has no browser export.
import { waypoint } from '@reduxjs/waypoint-vite'
// @ts-expect-error Consumers cannot import files outside the public exports map.
import { Link } from '@reduxjs/waypoint/src/index'
```
