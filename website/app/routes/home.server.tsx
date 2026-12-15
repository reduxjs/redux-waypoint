import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { documentAttributes } from '@reduxjs/waypoint'

import ThemeSwitcher from '../components/ThemeSwitcher'
import '../site.css'

type Module = typeof import('./home.server')

export function loader({ context }: LoaderArgs) {
  return { theme: String(context.get(documentAttributes).html?.['data-theme'] ?? 'system') }
}

export default function Home({ data }: RouteProps<Module>) {
  return (
    <>
      <title>Redux Waypoint</title>
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <link rel="icon" href="/redux-waypoint-compass.svg" />
      <ThemeSwitcher theme={data.theme} />
      <main>
        <h1>Redux Waypoint</h1>
        <p>Full-stack React, powered by Redux.</p>
      </main>
    </>
  )
}
