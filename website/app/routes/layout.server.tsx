import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { documentAttributes } from '@reduxjs/waypoint'

import { Footer, Header } from '../components/Navigation.server'
import '../site.css'

type Module = typeof import('./layout.server')

export function loader({ context }: LoaderArgs) {
  return { theme: String(context.get(documentAttributes).html?.['data-theme'] ?? 'system') }
}

export default function Layout({ children, data }: RouteProps<Module>) {
  return (
    <>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <link rel="icon" href="/redux-waypoint-compass.svg" />
      <Header theme={data.theme} />
      <main id="main">{children}</main>
      <Footer />
    </>
  )
}
