import { documentAttributes } from '@reduxjs/waypoint'

import { Footer, Header } from '../components/Navigation.server'
import '../site.css'

export function loader({ context }: Route.LoaderArgs) {
  return { theme: String(context.get(documentAttributes).html?.['data-theme'] ?? 'system') }
}

export default function Layout({ children, data }: Route.Props) {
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
