# Each example has its own route types

```tsx title="settings.tsx" route
import { action } from '@reduxjs/waypoint'

export const actions = { remove: action({ handler() {} }) }
export const routeId = 'settings'
```

```tsx title="settings.tsx" group="edit" route
import { action, useRouteData } from '@reduxjs/waypoint'

export const actions = { save: action({ handler() {} }) }
export function loader() {
  return { name: 'Robin' }
}
```

```tsx title="settings.tsx" group="edit" append
type Remove = Route.Action<'remove'>

export default function Settings({ data }: Route.Props) {
  useRouteData('settings')
  return <p>{data.email}</p>
}
```

# Caller inputs

```tsx title="components/Card.tsx" group="shop" component
export interface Inputs {
  productId: string
}

export function loader({ props }: Component.LoaderArgs) {
  return { url: '/products/' + props.productId }
}

export default function Card({ productId, data }: Component.Props) {
  return <a href={data.url}>{productId}</a>
}
```

```tsx group="shop"
import Card from './components/Card'

const card = <Card productId={42} />
```
