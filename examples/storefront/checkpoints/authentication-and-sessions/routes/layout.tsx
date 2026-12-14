import { Link, type LoaderArgs, type RouteProps } from '@reduxjs/waypoint'

import { countItems } from '../cart.server'
import { shopper } from '../session.server'
import '../storefront.css'

type Module = typeof import('./layout')

export function loader({ context }: LoaderArgs<Module>) {
  const session = context.get(shopper)
  return { count: countItems(session.cart), name: session.customer?.name ?? null }
}

export default function Layout({ children, data }: RouteProps<Module>) {
  return (
    <>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <link rel="icon" href="/summit.svg" />

      <header className="site-header">
        <Link className="wordmark" to="/">
          <img src="/summit.svg" width="52" height="40" alt="" />
          Waypoint Outfitters
        </Link>
        <nav aria-label="Main">
          <Link to="/">Home</Link>
          <Link to="/products">Catalog</Link>
          <Link to="/cart">Cart ({data.count})</Link>
          {data.name ? <Link to="/account">{data.name}’s account</Link> : <Link to="/sign-in">Sign in</Link>}
        </nav>
      </header>
      {children}
    </>
  )
}
