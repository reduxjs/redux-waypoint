import { Link, type RouteProps } from '@reduxjs/waypoint'

import '../storefront.css'

type Module = typeof import('./layout')

export default function Layout({ children }: RouteProps<Module>) {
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
        </nav>
      </header>
      {children}
    </>
  )
}
