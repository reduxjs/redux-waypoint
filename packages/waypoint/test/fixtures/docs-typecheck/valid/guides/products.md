# Related files

```ts title="products.server.ts" group="products"
import { action, response } from '@reduxjs/waypoint'

export function loader() {
  return { name: process.env.PRODUCT ?? 'Tea' }
}

export const actions = {
  rename: action({
    handler(input: { name: string }) {
      if (typeof input?.name !== 'string' || !input.name.trim()) {
        return response({ issues: [{ path: ['name'], message: 'Enter a product name.' }] }, { status: 422 })
      }

      return { name: input.name.trim() }
    },
  }),
}
```

```tsx group=products title="routes/products.tsx" {4-7} showLineNumbers
import type { RouteProps } from '@reduxjs/waypoint'
import type * as ProductsRoute from '../products.server'

import { Link } from '@reduxjs/waypoint'

export default function Products({ data, actions }: RouteProps<typeof ProductsRoute>) {
  document.title = data.name.toUpperCase()

  // @ts-expect-error The loader returns a string.
  data.name.toFixed()

  // @ts-expect-error The action requires a string.
  actions.rename({ name: 123 })

  // @ts-expect-error Referencing the server project must not bring its globals into this file.
  process.cwd()

  // @ts-expect-error Groups with the same name on different pages are independent.
  quantity.toFixed()

  return <Link to="/" onClick={() => actions.rename({ name: 'Coffee' })}>{data.name}</Link>
}
```

```ts title="vite.config.ts"
import { createNodeHandler } from '@reduxjs/waypoint-node'
import { createWaypointServer } from '@reduxjs/waypoint-server'
import { waypoint } from '@reduxjs/waypoint-vite'

const server = await createWaypointServer(process.cwd())
server.on(
  'request',
  createNodeHandler(() => new Response('Hello')),
)

export default { plugins: [waypoint()] }
```
