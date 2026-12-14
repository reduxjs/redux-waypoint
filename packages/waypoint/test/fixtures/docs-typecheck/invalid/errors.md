# Failures

> ```ts title="count.ts" "no-check" {1}
> const count: number = 'five'
> ```

```tsx title="products.tsx"
process.cwd()
```

```ts title="products.server.ts"
document.title = 'Hello'
```

```ts
// @ts-expect-error This directive is unused.
const value = 'hello'
```

```ts
import { missingExport } from '@reduxjs/waypoint'
```

<!-- typecheck
```ts title="support.ts"
const missing = unknownValue
```
-->
